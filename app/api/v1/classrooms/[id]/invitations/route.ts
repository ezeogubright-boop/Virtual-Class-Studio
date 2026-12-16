// app/api/v1/classrooms/[id]/invitations/route.ts
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomInvitations, classrooms } from '@/src/db/schema.ts';
import { authenticateRequest, logAudit } from '@/src/lib/auth-server.ts';

const createInviteSchema = z.object({
  expiresInHours: z.number().int().min(1).max(720).optional(),
  maxUses: z.number().int().min(1).max(1000).optional(),
});

export async function GET(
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

    if (!classroom) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (classroom.instructorId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const rows = await db
      .select()
      .from(classroomInvitations)
      .where(eq(classroomInvitations.classroomId, classroomId))
      .orderBy(desc(classroomInvitations.createdAt));

    return NextResponse.json({ invitations: rows });
  } catch (error) {
    console.error('Invitations GET error:', error);
    return NextResponse.json({ error: 'Failed to load invitations.' }, { status: 500 });
  }
}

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

    if (!classroom) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (classroom.instructorId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const parsed = createInviteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid invitation options.' }, { status: 400 });
    }

    const token = crypto.randomBytes(12).toString('base64url');
    const expiresAt = parsed.data.expiresInHours
      ? new Date(Date.now() + parsed.data.expiresInHours * 3600 * 1000)
      : null;

    const [created] = await db
      .insert(classroomInvitations)
      .values({
        classroomId,
        token,
        createdById: user.id,
        maxUses: parsed.data.maxUses || null,
        expiresAt,
      })
      .returning();

    await logAudit(user.id, 'invitation.created', 'classroom', String(classroomId));
    return NextResponse.json({ invitation: created }, { status: 201 });
  } catch (error) {
    console.error('Invitations POST error:', error);
    return NextResponse.json({ error: 'Failed to create invitation.' }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const classroomId = Number(id);
    const inviteId = Number(req.nextUrl.searchParams.get('inviteId'));

    const [classroom] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!classroom) return NextResponse.json({ error: 'Not found' }, { status: 404 });
    if (classroom.instructorId !== user.id && user.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db
      .update(classroomInvitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(classroomInvitations.id, inviteId),
          eq(classroomInvitations.classroomId, classroomId)
        )
      );

    await logAudit(user.id, 'invitation.revoked', 'invitation', String(inviteId));
    return NextResponse.json({ revoked: true });
  } catch (error) {
    console.error('Invitations DELETE error:', error);
    return NextResponse.json({ error: 'Failed to revoke invitation.' }, { status: 500 });
  }
}
