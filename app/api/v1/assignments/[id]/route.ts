// app/api/v1/assignments/[id]/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, desc, eq } from 'drizzle-orm';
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

const patchAssignmentSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update'),
    title: z.string().trim().min(2).max(160).optional(),
    description: z.string().trim().max(1000).optional(),
    instructions: z.string().trim().min(3).max(10000).optional(),
    assignmentType: z.enum(['coding', 'written', 'project']).optional(),
    language: z.string().trim().min(1).max(50).optional(),
    starterCode: z.string().max(50000).optional(),
    dueAt: z.string().nullable().optional(),
    maxScore: z.number().int().min(1).max(1000).optional(),
    status: z.enum(['published', 'draft', 'closed']).optional(),
  }),
  z.object({
    action: z.literal('grade'),
    submissionId: z.number().int().positive(),
    score: z.number().int().min(0).max(1000),
    feedback: z.string().trim().max(4000).default(''),
  }),
]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const assignmentId = Number(id);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return NextResponse.json({ error: 'Invalid assignment ID.' }, { status: 400 });
    }

    const rows = await db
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
      .where(eq(assignments.id, assignmentId))
      .limit(1);

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Assignment not found.' }, { status: 404 });
    }

    const item = rows[0];
    const isAdminOrInstructor =
      user.role === 'admin' ||
      isAuthorizedAdmin(user) ||
      item.assignment.createdById === user.id;

    if (isAdminOrInstructor) {
      const subRows = await db
        .select({
          submission: assignmentSubmissions,
          studentName: users.name,
          studentEmail: users.email,
        })
        .from(assignmentSubmissions)
        .innerJoin(users, eq(assignmentSubmissions.studentId, users.id))
        .where(eq(assignmentSubmissions.assignmentId, assignmentId))
        .orderBy(desc(assignmentSubmissions.updatedAt));

      return NextResponse.json({
        isInstructor: true,
        assignment: {
          ...item.assignment,
          classroomTitle: item.classroomTitle || null,
          classroomCode: item.classroomCode || null,
          instructorName: item.instructorName,
          submissions: subRows.map((s) => ({
            ...s.submission,
            studentName: s.studentName,
            studentEmail: s.studentEmail,
          })),
        },
      });
    }

    if (item.assignment.status === 'draft') {
      return NextResponse.json({ error: 'Assignment not found.' }, { status: 404 });
    }

    if (item.assignment.classroomId !== null && item.classroomVisibility !== 'public') {
      const memberRows = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, item.assignment.classroomId),
            eq(classroomMembers.userId, user.id),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        )
        .limit(1);
      if (memberRows.length === 0) {
        return NextResponse.json({ error: 'Assignment access denied.' }, { status: 403 });
      }
    }

    const [mySub] = await db
      .select()
      .from(assignmentSubmissions)
      .where(
        and(
          eq(assignmentSubmissions.assignmentId, assignmentId),
          eq(assignmentSubmissions.studentId, user.id)
        )
      )
      .limit(1);

    return NextResponse.json({
      isInstructor: false,
      assignment: {
        ...item.assignment,
        classroomTitle: item.classroomTitle || null,
        classroomCode: item.classroomCode || null,
        instructorName: item.instructorName,
        mySubmission: mySub || null,
      },
    });
  } catch (error) {
    console.error('Assignment detail GET error:', error);
    return NextResponse.json({ error: 'Failed to load assignment.' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const assignmentId = Number(id);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return NextResponse.json({ error: 'Invalid assignment ID.' }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(assignments)
      .where(eq(assignments.id, assignmentId))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: 'Assignment not found.' }, { status: 404 });
    }

    const canManage =
      user.role === 'admin' || isAuthorizedAdmin(user) || existing.createdById === user.id;
    if (!canManage) {
      return NextResponse.json(
        { error: 'Only authorized instructors or administrators can modify assignments.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = patchAssignmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid update payload.' },
        { status: 400 }
      );
    }

    if (parsed.data.action === 'grade') {
      if (parsed.data.score > existing.maxScore) {
        return NextResponse.json(
          { error: `Score cannot exceed max score (${existing.maxScore}).` },
          { status: 400 }
        );
      }

      const [graded] = await db
        .update(assignmentSubmissions)
        .set({
          score: parsed.data.score,
          feedback: parsed.data.feedback,
          status: 'graded',
          gradedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(assignmentSubmissions.id, parsed.data.submissionId),
            eq(assignmentSubmissions.assignmentId, assignmentId)
          )
        )
        .returning();

      if (!graded) {
        return NextResponse.json({ error: 'Submission not found.' }, { status: 404 });
      }

      await createNotification(
        graded.studentId,
        'assignment_graded',
        `Assignment Graded: ${existing.title}`,
        `You scored ${graded.score}/${existing.maxScore}.${graded.feedback ? ` Feedback: ${graded.feedback.slice(0, 120)}` : ''}`,
        '/student?tab=assignments'
      );

      const hub = getRealtimeHub();
      hub.sendToUser(graded.studentId, 'assignment:graded', { assignmentId, submission: graded });
      hub.broadcastToAdmins('assignment:graded', { assignmentId, submission: graded });

      await logAudit(user.id, 'assignment.graded', 'assignment_submission', String(graded.id), {
        assignmentId,
        studentId: graded.studentId,
        score: graded.score,
      });

      return NextResponse.json({ submission: graded });
    }

    const updateData = parsed.data;
    let nextDueAt: Date | null | undefined = undefined;
    if (updateData.dueAt !== undefined) {
      if (!updateData.dueAt) {
        nextDueAt = null;
      } else {
        const d = new Date(updateData.dueAt);
        if (Number.isNaN(d.getTime())) {
          return NextResponse.json({ error: 'Invalid due date.' }, { status: 400 });
        }
        nextDueAt = d;
      }
    }

    const [updated] = await db
      .update(assignments)
      .set({
        ...(updateData.title !== undefined ? { title: updateData.title } : {}),
        ...(updateData.description !== undefined ? { description: updateData.description } : {}),
        ...(updateData.instructions !== undefined ? { instructions: updateData.instructions } : {}),
        ...(updateData.assignmentType !== undefined
          ? { assignmentType: updateData.assignmentType }
          : {}),
        ...(updateData.language !== undefined ? { language: updateData.language } : {}),
        ...(updateData.starterCode !== undefined ? { starterCode: updateData.starterCode } : {}),
        ...(nextDueAt !== undefined ? { dueAt: nextDueAt } : {}),
        ...(updateData.maxScore !== undefined ? { maxScore: updateData.maxScore } : {}),
        ...(updateData.status !== undefined ? { status: updateData.status } : {}),
        updatedAt: new Date(),
      })
      .where(eq(assignments.id, assignmentId))
      .returning();

    const hub = getRealtimeHub();
    hub.broadcastToAdmins('assignment:updated', { assignment: updated });
    hub.broadcastToAllStudents('assignment:updated', { assignment: updated });

    await logAudit(user.id, 'assignment.updated', 'assignment', String(assignmentId));
    return NextResponse.json({ assignment: updated });
  } catch (error) {
    console.error('Assignment PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update assignment.' }, { status: 500 });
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
    const assignmentId = Number(id);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return NextResponse.json({ error: 'Invalid assignment ID.' }, { status: 400 });
    }

    const [existing] = await db
      .select()
      .from(assignments)
      .where(eq(assignments.id, assignmentId))
      .limit(1);

    if (!existing) {
      return NextResponse.json({ error: 'Assignment not found.' }, { status: 404 });
    }

    const canManage =
      user.role === 'admin' || isAuthorizedAdmin(user) || existing.createdById === user.id;
    if (!canManage) {
      return NextResponse.json(
        { error: 'Only authorized instructors or administrators can delete assignments.' },
        { status: 403 }
      );
    }

    await db.delete(assignments).where(eq(assignments.id, assignmentId));
    const hub = getRealtimeHub();
    hub.broadcastToAdmins('assignment:deleted', { assignmentId });
    hub.broadcastToAllStudents('assignment:deleted', { assignmentId });
    await logAudit(user.id, 'assignment.deleted', 'assignment', String(assignmentId));
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error('Assignment DELETE error:', error);
    return NextResponse.json({ error: 'Failed to delete assignment.' }, { status: 500 });
  }
}
