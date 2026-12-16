// app/api/v1/participants/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms, users } from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const q = (req.nextUrl.searchParams.get('q') || '').trim().toLowerCase();
    const statusFilter = req.nextUrl.searchParams.get('status') || '';
    const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') || 1));
    const pageSize = Math.min(50, Math.max(5, Number(req.nextUrl.searchParams.get('pageSize') || 15)));

    const isPrivileged = user.role === 'admin' || user.role === 'instructor';
    let classroomIds: number[] = [];
    if (user.role === 'admin') {
      const allCls = await db.select({ id: classrooms.id }).from(classrooms);
      classroomIds = allCls.map((c) => c.id);
    } else if (user.role === 'instructor') {
      const owned = await db
        .select({ id: classrooms.id })
        .from(classrooms)
        .where(eq(classrooms.instructorId, user.id));
      classroomIds = owned.map((c) => c.id);
    } else {
      const mine = await db
        .select({ id: classroomMembers.classroomId })
        .from(classroomMembers)
        .where(eq(classroomMembers.userId, user.id));
      classroomIds = mine.map((m) => m.id);
    }

    if (classroomIds.length === 0) {
      return NextResponse.json({ participants: [], total: 0, page, pageSize });
    }

    const rows = await db
      .select({
        id: classroomMembers.id,
        userId: users.id,
        name: users.name,
        email: users.email,
        avatarUrl: users.avatarUrl,
        classroomId: classrooms.id,
        classroomTitle: classrooms.title,
        classroomCode: classrooms.code,
        membershipStatus: classroomMembers.membershipStatus,
        attendanceStatus: classroomMembers.attendanceStatus,
        isOnline: classroomMembers.isOnline,
        micAllowed: classroomMembers.micAllowed,
        canEditCode: classroomMembers.canEditCode,
        joinedAt: classroomMembers.joinedAt,
      })
      .from(classroomMembers)
      .innerJoin(users, eq(classroomMembers.userId, users.id))
      .innerJoin(classrooms, eq(classroomMembers.classroomId, classrooms.id))
      .where(
        isPrivileged
          ? inArray(classroomMembers.classroomId, classroomIds)
          : and(
              inArray(classroomMembers.classroomId, classroomIds),
              eq(classroomMembers.userId, user.id)
            )
      )
      .orderBy(desc(classroomMembers.joinedAt));

    const filtered = rows.filter((r) => {
      const matchesQ =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.classroomTitle.toLowerCase().includes(q);
      const matchesStatus =
        !statusFilter ||
        r.attendanceStatus === statusFilter ||
        r.membershipStatus === statusFilter;
      return matchesQ && matchesStatus;
    });

    const total = filtered.length;
    const start = (page - 1) * pageSize;
    const paginated = filtered.slice(start, start + pageSize);

    return NextResponse.json({
      participants: paginated,
      total,
      page,
      pageSize,
    });
  } catch (error) {
    console.error('Participants directory GET error:', error);
    return NextResponse.json({ error: 'Failed to load participants.' }, { status: 500 });
  }
}
