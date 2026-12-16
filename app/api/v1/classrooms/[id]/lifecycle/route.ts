// app/api/v1/classrooms/[id]/lifecycle/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms, classroomSessions } from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  logAudit,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const lifecycleSchema = z.object({
  action: z.enum(['start', 'pause', 'resume', 'end', 'archive']),
  summary: z.string().max(800).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const [classroom] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!classroom) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
    if (classroom.instructorId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json();
    const parsed = lifecycleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid lifecycle action.' }, { status: 400 });
    }

    const { action, summary } = parsed.data;
    const now = new Date();
    let newStatus = classroom.status;
    const hub = getRealtimeHub();

    if (action === 'start') {
      newStatus = 'live';
      await db
        .update(classrooms)
        .set({ status: 'live', startedAt: classroom.startedAt || now, updatedAt: now })
        .where(eq(classrooms.id, classroomId));

      await db.insert(classroomSessions).values({
        classroomId,
        startedById: user.id,
        status: 'live',
        peakParticipants: Math.max(1, hub.getRoomPeers(classroomId).length),
      });

      const members = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, classroomId),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        );

      for (const m of members) {
        await createNotification(
          m.userId,
          'class_start',
          'Classroom is Live',
          `${classroom.title} has started. Join the live coding workspace now.`,
          `/studio/${classroomId}`
        );
      }
    } else if (action === 'pause') {
      newStatus = 'paused';
      await db
        .update(classrooms)
        .set({ status: 'paused', updatedAt: now })
        .where(eq(classrooms.id, classroomId));
    } else if (action === 'resume') {
      newStatus = 'live';
      await db
        .update(classrooms)
        .set({ status: 'live', updatedAt: now })
        .where(eq(classrooms.id, classroomId));
    } else if (action === 'end') {
      newStatus = 'completed';
      await db
        .update(classrooms)
        .set({ status: 'completed', endedAt: now, updatedAt: now })
        .where(eq(classrooms.id, classroomId));

      const activeSessions = await db
        .select()
        .from(classroomSessions)
        .where(eq(classroomSessions.classroomId, classroomId))
        .orderBy(desc(classroomSessions.startedAt))
        .limit(1);

      if (activeSessions.length > 0 && !activeSessions[0].endedAt) {
        await db
          .update(classroomSessions)
          .set({
            status: 'completed',
            endedAt: now,
            summary: summary || 'Completed live classroom session.',
          })
          .where(eq(classroomSessions.id, activeSessions[0].id));
      }
    } else if (action === 'archive') {
      newStatus = 'archived';
      await db
        .update(classrooms)
        .set({ status: 'archived', updatedAt: now })
        .where(eq(classrooms.id, classroomId));
    }

    await logAudit(user.id, `classroom.${action}`, 'classroom', String(classroomId));

    const statusPayload = {
      classroomId,
      status: newStatus,
      action,
      title: classroom.title,
    };
    hub.broadcastToRoom(classroomId, 'classroom:status-changed', statusPayload);
    hub.broadcastToAdmins('classroom:status-changed', statusPayload);
    hub.broadcastToAllStudents('classroom:status-changed', statusPayload);

    return NextResponse.json({ status: newStatus, action });
  } catch (error) {
    console.error('Lifecycle error:', error);
    return NextResponse.json({ error: 'Failed to update classroom session.' }, { status: 500 });
  }
}
