// app/api/v1/classrooms/[id]/livekit-token/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { AccessToken } from 'livekit-server-sdk';
import { and, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms } from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';

export async function GET(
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

    if (!cls) return NextResponse.json({ error: 'Classroom not found.' }, { status: 404 });

    const isInstructor = cls.instructorId === user.id || user.role === 'admin';
    let canPublish = isInstructor;

    if (!isInstructor) {
      const [member] = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, classroomId),
            eq(classroomMembers.userId, user.id),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        )
        .limit(1);
      if (!member) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      canPublish = member.micAllowed;
    }

    const lkUrl = process.env.LIVEKIT_URL;
    const lkKey = process.env.LIVEKIT_API_KEY;
    const lkSecret = process.env.LIVEKIT_API_SECRET;

    if (!lkUrl || !lkKey || !lkSecret) {
      return NextResponse.json({
        mode: 'webrtc-p2p',
        livekitConfigured: false,
        canPublish,
        roomName: `vcs-classroom-${classroomId}`,
      });
    }

    const at = new AccessToken(lkKey, lkSecret, {
      identity: String(user.id),
      name: user.name,
    });
    at.addGrant({
      roomJoin: true,
      room: `vcs-classroom-${classroomId}`,
      canPublish,
      canSubscribe: true,
    });

    const token = await at.toJwt();
    return NextResponse.json({
      mode: 'livekit',
      livekitConfigured: true,
      url: lkUrl,
      token,
      canPublish,
      roomName: `vcs-classroom-${classroomId}`,
    });
  } catch (error) {
    console.error('LiveKit token error:', error);
    return NextResponse.json({ error: 'Failed to prepare audio token.' }, { status: 500 });
  }
}
