// app/api/v1/assignments/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq, ne } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  classroomMembers,
  classrooms,
  users,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  isAuthorizedAdmin,
  logAudit,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const createAssignmentSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(160),
  description: z.string().trim().max(1000).default(''),
  instructions: z.string().trim().min(3, 'Instructions are required').max(10000),
  assignmentType: z.enum(['coding', 'written', 'project']).default('coding'),
  language: z.string().trim().min(1).max(50).default('JavaScript'),
  starterCode: z.string().max(50000).default(''),
  classroomId: z.number().int().positive().nullable().optional(),
  dueAt: z.string().nullable().optional(),
  maxScore: z.number().int().min(1).max(1000).default(100),
  status: z.enum(['published', 'draft', 'closed']).default('published'),
});

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const isAdminOrInstructor =
      user.role === 'admin' || user.role === 'instructor' || isAuthorizedAdmin(user);

    if (isAdminOrInstructor) {
      const [rows, subRows] = await Promise.all([
        db
          .select({
            assignment: assignments,
            classroomTitle: classrooms.title,
            classroomCode: classrooms.code,
            instructorName: users.name,
          })
          .from(assignments)
          .leftJoin(classrooms, eq(assignments.classroomId, classrooms.id))
          .innerJoin(users, eq(assignments.createdById, users.id))
          .orderBy(desc(assignments.createdAt)),
        db
          .select({
            submission: assignmentSubmissions,
            studentName: users.name,
            studentEmail: users.email,
          })
          .from(assignmentSubmissions)
          .innerJoin(users, eq(assignmentSubmissions.studentId, users.id))
          .orderBy(desc(assignmentSubmissions.updatedAt)),
      ]);

      const submissionsByAssignment = new Map<
        number,
        Array<{
          id: number;
          assignmentId: number;
          studentId: number;
          studentName: string;
          studentEmail: string;
          content: string;
          codeAnswer: string;
          notes: string;
          status: string;
          score: number | null;
          feedback: string | null;
          submittedAt: Date | null;
          gradedAt: Date | null;
          updatedAt: Date;
        }>
      >();

      let totalSubmissions = 0;
      let pendingGrading = 0;
      for (const s of subRows) {
        if (s.submission.status === 'submitted' || s.submission.status === 'graded') {
          totalSubmissions += 1;
        }
        if (s.submission.status === 'submitted') {
          pendingGrading += 1;
        }
        const list = submissionsByAssignment.get(s.submission.assignmentId) || [];
        list.push({
          ...s.submission,
          studentName: s.studentName,
          studentEmail: s.studentEmail,
        });
        submissionsByAssignment.set(s.submission.assignmentId, list);
      }

      const visibleRows =
        user.role === 'admin' || isAuthorizedAdmin(user)
          ? rows
          : rows.filter((r) => r.assignment.createdById === user.id);

      return NextResponse.json({
        isInstructor: true,
        summary: {
          totalAssignments: visibleRows.length,
          totalSubmissions,
          pendingGrading,
        },
        assignments: visibleRows.map((r) => ({
          ...r.assignment,
          classroomTitle: r.classroomTitle || null,
          classroomCode: r.classroomCode || null,
          instructorName: r.instructorName,
          submissions: submissionsByAssignment.get(r.assignment.id) || [],
        })),
      });
    }

    // Student view: published/closed assignments scoped cleanly to student's enrolled classrooms or global assignments
    const [memberships, allAssignments, mySubs] = await Promise.all([
      db
        .select({ classroomId: classroomMembers.classroomId })
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.userId, user.id),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        ),
      db
        .select({
          assignment: assignments,
          classroomTitle: classrooms.title,
          classroomCode: classrooms.code,
          classroomVisibility: classrooms.visibility,
          instructorName: users.name,
        })
        .from(assignments)
        .leftJoin(classrooms, eq(assignments.classroomId, classrooms.id))
        .innerJoin(users, eq(assignments.createdById, users.id))
        .where(ne(assignments.status, 'draft'))
        .orderBy(desc(assignments.createdAt)),
      db
        .select()
        .from(assignmentSubmissions)
        .where(eq(assignmentSubmissions.studentId, user.id)),
    ]);

    const enrolledSet = new Set(memberships.map((m) => m.classroomId));
    const subMap = new Map(mySubs.map((s) => [s.assignmentId, s]));

    const accessible = allAssignments.filter(
      (r) =>
        r.assignment.classroomId === null ||
        enrolledSet.has(r.assignment.classroomId) ||
        r.classroomVisibility === 'public'
    );

    return NextResponse.json({
      isInstructor: false,
      assignments: accessible.map((r) => ({
        ...r.assignment,
        classroomTitle: r.classroomTitle || null,
        classroomCode: r.classroomCode || null,
        instructorName: r.instructorName,
        mySubmission: subMap.get(r.assignment.id) || null,
      })),
    });
  } catch (error) {
    console.error('Assignments GET error:', error);
    return NextResponse.json({ error: 'Failed to load assignments.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (user.role !== 'admin' && user.role !== 'instructor' && !isAuthorizedAdmin(user)) {
      return NextResponse.json(
        { error: 'Only instructors or administrators can create assignments.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = createAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid assignment data.' },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.classroomId) {
      const [cls] = await db
        .select()
        .from(classrooms)
        .where(eq(classrooms.id, data.classroomId))
        .limit(1);
      if (!cls) {
        return NextResponse.json({ error: 'Selected classroom not found.' }, { status: 404 });
      }
      if (user.role !== 'admin' && cls.instructorId !== user.id) {
        return NextResponse.json(
          { error: 'You do not have permission to assign work to this classroom.' },
          { status: 403 }
        );
      }
    }

    let dueAtDate: Date | null = null;
    if (data.dueAt && data.dueAt.trim()) {
      const d = new Date(data.dueAt);
      if (Number.isNaN(d.getTime())) {
        return NextResponse.json({ error: 'Invalid due date.' }, { status: 400 });
      }
      dueAtDate = d;
    }

    const [created] = await db
      .insert(assignments)
      .values({
        classroomId: data.classroomId ?? null,
        createdById: user.id,
        title: data.title,
        description: data.description,
        instructions: data.instructions,
        assignmentType: data.assignmentType,
        language: data.language,
        starterCode: data.starterCode,
        dueAt: dueAtDate,
        maxScore: data.maxScore,
        status: data.status,
      })
      .returning();

    await logAudit(user.id, 'assignment.created', 'assignment', String(created.id), {
      title: created.title,
      classroomId: created.classroomId,
    });

    const hub = getRealtimeHub();
    hub.broadcastToAdmins('assignment:created', { assignment: created });

    if (created.status === 'published') {
      const recipientIds = created.classroomId
        ? (
            await db
              .select({ userId: classroomMembers.userId })
              .from(classroomMembers)
              .where(
                and(
                  eq(classroomMembers.classroomId, created.classroomId),
                  eq(classroomMembers.membershipStatus, 'approved')
                )
              )
              .limit(100)
          ).map((r) => r.userId)
        : (
            await db
              .select({ id: users.id })
              .from(users)
              .where(eq(users.role, 'student'))
              .limit(100)
          ).map((r) => r.id);

      await Promise.all(
        recipientIds.map((sid) =>
          createNotification(
            sid,
            'assignment_published',
            `New Assignment: ${created.title}`,
            `${user.name} published a new ${created.language} assignment.`,
            '/student?tab=assignments'
          )
        )
      );

      if (!created.classroomId) {
        hub.broadcastToAllStudents('assignment:published', { assignment: created });
      } else {
        for (const sid of recipientIds) {
          hub.sendToUser(sid, 'assignment:published', { assignment: created });
        }
      }
    }

    return NextResponse.json({ assignment: created }, { status: 201 });
  } catch (error) {
    console.error('Assignments POST error:', error);
    return NextResponse.json({ error: 'Failed to create assignment.' }, { status: 500 });
  }
}
