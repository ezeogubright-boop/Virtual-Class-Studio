// app/api/v1/history/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  classroomMembers,
  classrooms,
  classroomSessions,
  resources,
  users,
} from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const isPrivileged = user.role === 'admin' || user.role === 'instructor';
    let classroomIds: number[] = [];
    if (user.role === 'admin') {
      const all = await db.select({ id: classrooms.id }).from(classrooms);
      classroomIds = all.map((c) => c.id);
    } else if (user.role === 'instructor') {
      const owned = await db
        .select({ id: classrooms.id })
        .from(classrooms)
        .where(eq(classrooms.instructorId, user.id));
      classroomIds = owned.map((c) => c.id);
    } else {
      const joined = await db
        .select({ classroomId: classroomMembers.classroomId })
        .from(classroomMembers)
        .where(eq(classroomMembers.userId, user.id));
      classroomIds = joined.map((j) => j.classroomId);
    }

    if (classroomIds.length === 0) {
      return NextResponse.json({ sessions: [] });
    }

    const sessions = await db
      .select({
        session: classroomSessions,
        classroomTitle: classrooms.title,
        classroomCode: classrooms.code,
        classroomStatus: classrooms.status,
        language: classrooms.language,
        recordingConsentEnabled: classrooms.recordingConsentEnabled,
        instructorName: users.name,
      })
      .from(classroomSessions)
      .innerJoin(classrooms, eq(classroomSessions.classroomId, classrooms.id))
      .innerJoin(users, eq(classrooms.instructorId, users.id))
      .where(inArray(classroomSessions.classroomId, classroomIds))
      .orderBy(desc(classroomSessions.startedAt));

    const allMembers = await db
      .select({
        classroomId: classroomMembers.classroomId,
        attendanceStatus: classroomMembers.attendanceStatus,
        userName: users.name,
      })
      .from(classroomMembers)
      .innerJoin(users, eq(classroomMembers.userId, users.id))
      .where(
        isPrivileged
          ? inArray(classroomMembers.classroomId, classroomIds)
          : and(
              inArray(classroomMembers.classroomId, classroomIds),
              eq(classroomMembers.userId, user.id)
            )
      );

    const allResources = await db
      .select()
      .from(resources)
      .where(inArray(resources.classroomId, classroomIds));

    const enriched = sessions.map((row) => {
      const members = allMembers.filter((m) => m.classroomId === row.session.classroomId);
      const classRes = allResources.filter((r) => r.classroomId === row.session.classroomId);
      return {
        ...row.session,
        classroomTitle: row.classroomTitle,
        classroomCode: row.classroomCode,
        classroomStatus: row.classroomStatus,
        language: row.language,
        recordingConsentEnabled: row.recordingConsentEnabled,
        instructorName: row.instructorName,
        attendanceCount: members.filter((m) => m.attendanceStatus === 'present').length,
        totalMembers: members.length,
        resources: classRes,
      };
    });

    return NextResponse.json({ sessions: enriched });
  } catch (error) {
    console.error('History GET error:', error);
    return NextResponse.json({ error: 'Failed to load classroom history.' }, { status: 500 });
  }
}
