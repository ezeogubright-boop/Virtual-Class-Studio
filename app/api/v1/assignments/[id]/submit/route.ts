// app/api/v1/assignments/[id]/submit/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  assignments,
  assignmentSubmissions,
  classroomMembers,
  classrooms,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  logAudit,
  notifyPrimaryAdmin,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const submitSchema = z.object({
  content: z.string().max(50000).default(''),
  codeAnswer: z.string().max(100000).default(''),
  notes: z.string().max(5000).default(''),
  mode: z.enum(['draft', 'submit']).default('submit'),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) {
      return NextResponse.json({ error: 'Please sign in to submit assignments.' }, { status: 401 });
    }

    const { id } = await context.params;
    const assignmentId = Number(id);
    if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
      return NextResponse.json({ error: 'Invalid assignment ID.' }, { status: 400 });
    }

    const rows = await db
      .select({
        assignment: assignments,
        classroomVisibility: classrooms.visibility,
      })
      .from(assignments)
      .leftJoin(classrooms, eq(assignments.classroomId, classrooms.id))
      .where(eq(assignments.id, assignmentId))
      .limit(1);

    if (rows.length === 0 || rows[0].assignment.status === 'draft') {
      return NextResponse.json({ error: 'Assignment not found.' }, { status: 404 });
    }

    const { assignment, classroomVisibility } = rows[0];
    if (assignment.status === 'closed') {
      return NextResponse.json(
        { error: 'This assignment is closed and no longer accepts submissions.' },
        { status: 400 }
      );
    }

    if (assignment.classroomId !== null && classroomVisibility !== 'public') {
      const [member] = await db
        .select()
        .from(classroomMembers)
        .where(
          and(
            eq(classroomMembers.classroomId, assignment.classroomId),
            eq(classroomMembers.userId, user.id),
            eq(classroomMembers.membershipStatus, 'approved')
          )
        )
        .limit(1);
      if (!member) {
        return NextResponse.json(
          { error: 'Join the assigned classroom first to submit this assignment.' },
          { status: 401 }
        );
      }
    }

    const body = await req.json();
    const parsed = submitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid submission payload.' },
        { status: 400 }
      );
    }

    const { content, codeAnswer, notes, mode } = parsed.data;
    if (mode === 'submit' && !content.trim() && !codeAnswer.trim()) {
      return NextResponse.json(
        { error: 'Please write your answer or code solution before submitting.' },
        { status: 400 }
      );
    }

    const now = new Date();
    const nextStatus = mode === 'submit' ? 'submitted' : 'draft';

    const [submission] = await db
      .insert(assignmentSubmissions)
      .values({
        assignmentId,
        studentId: user.id,
        content,
        codeAnswer,
        notes,
        status: nextStatus,
        submittedAt: mode === 'submit' ? now : null,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [assignmentSubmissions.assignmentId, assignmentSubmissions.studentId],
        set: {
          content,
          codeAnswer,
          notes,
          status: nextStatus,
          ...(mode === 'submit' ? { submittedAt: now } : {}),
          updatedAt: now,
        },
      })
      .returning();

    if (mode === 'submit') {
      await createNotification(
        assignment.createdById,
        'assignment_submitted',
        `Submission Received: ${assignment.title}`,
        `${user.name} (${user.email}) submitted work for "${assignment.title}".`,
        '/assignments'
      );
      await notifyPrimaryAdmin(
        'assignment_submitted',
        `Submission Received: ${assignment.title}`,
        `${user.name} (${user.email}) submitted work for "${assignment.title}".`,
        '/assignments',
        assignment.createdById
      );
      getRealtimeHub().broadcastToAdmins('assignment:submitted', {
        assignmentId,
        submissionId: submission.id,
        studentId: user.id,
        studentName: user.name,
        studentEmail: user.email,
        title: assignment.title,
      });
      await logAudit(user.id, 'assignment.submitted', 'assignment_submission', String(submission.id), {
        assignmentId,
      });
    }

    return NextResponse.json({ submission });
  } catch (error) {
    console.error('Assignment submit POST error:', error);
    return NextResponse.json({ error: 'Failed to save assignment submission.' }, { status: 500 });
  }
}
