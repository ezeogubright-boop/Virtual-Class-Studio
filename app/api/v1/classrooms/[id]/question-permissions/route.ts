// app/api/v1/classrooms/[id]/question-permissions/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classrooms, questionPermissions } from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [perm] = await db
      .select()
      .from(questionPermissions)
      .where(eq(questionPermissions.classroomId, classroomId))
      .limit(1);

    return NextResponse.json({ permission: perm || null });
  } catch (error) {
    console.error('Question permissions GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch permissions.' }, { status: 500 });
  }
}

const patchPermSchema = z.object({
  writtenEnabled: z.boolean().optional(),
  voiceEnabled: z.boolean().optional(),
  windowMode: z.enum(['open', 'timed', 'closed', 'selective']).optional(),
  durationSeconds: z.number().int().min(30).max(7200).optional(),
  extendSeconds: z.number().int().min(30).max(3600).optional(),
  allowedUserIds: z.array(z.number().int().positive()).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [cls] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!cls || (cls.instructorId !== user.id && user.role !== 'admin')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = patchPermSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid permission update.' }, { status: 400 });
    }

    const [current] = await db
      .select()
      .from(questionPermissions)
      .where(eq(questionPermissions.classroomId, classroomId))
      .limit(1);

    const nextMode = parsed.data.windowMode ?? current?.windowMode ?? 'open';
    const nextWritten = parsed.data.writtenEnabled ?? current?.writtenEnabled ?? true;
    const nextVoice = parsed.data.voiceEnabled ?? current?.voiceEnabled ?? true;
    const nextDuration = parsed.data.durationSeconds ?? current?.durationSeconds ?? 300;
    const nextAllowed = parsed.data.allowedUserIds ?? current?.allowedUserIds ?? [];

    let windowExpiresAt: Date | null = current?.windowExpiresAt || null;
    if (parsed.data.extendSeconds && current?.windowExpiresAt) {
      const base = Math.max(Date.now(), new Date(current.windowExpiresAt).getTime());
      windowExpiresAt = new Date(base + parsed.data.extendSeconds * 1000);
    } else if (nextMode === 'timed') {
      windowExpiresAt = new Date(Date.now() + nextDuration * 1000);
    } else if (nextMode === 'open' || nextMode === 'closed') {
      windowExpiresAt = null;
    }

    const historyEntry = {
      mode: nextMode,
      written: nextWritten,
      voice: nextVoice,
      durationSeconds: nextDuration,
      timestamp: new Date().toISOString(),
    };
    const nextHistory = [...(current?.historyJson || []).slice(-25), historyEntry];

    const [updated] = await db
      .update(questionPermissions)
      .set({
        writtenEnabled: nextWritten,
        voiceEnabled: nextVoice,
        windowMode: nextMode,
        durationSeconds: nextDuration,
        windowExpiresAt,
        allowedUserIds: nextAllowed,
        historyJson: nextHistory,
        updatedAt: new Date(),
      })
      .where(eq(questionPermissions.classroomId, classroomId))
      .returning();

    const hub = getRealtimeHub();
    hub.broadcastToRoom(classroomId, 'question:permission-updated', updated);
    return NextResponse.json({ permission: updated });
  } catch (error) {
    console.error('Question permissions PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update question permissions.' }, { status: 500 });
  }
}
