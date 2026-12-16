// app/api/v1/auth/export/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  classroomMembers,
  classrooms,
  notifications,
  payments,
  questions,
  userSubscriptions,
} from '@/src/db/schema.ts';
import { authenticateRequest, logAudit, sanitizeUser } from '@/src/lib/auth-server.ts';

export async function GET(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const [ownedClassrooms, memberships, myQuestions, mySubs, myPayments, myNotifications] =
      await Promise.all([
        db.select().from(classrooms).where(eq(classrooms.instructorId, user.id)),
        db.select().from(classroomMembers).where(eq(classroomMembers.userId, user.id)),
        db.select().from(questions).where(eq(questions.authorId, user.id)),
        db.select().from(userSubscriptions).where(eq(userSubscriptions.userId, user.id)),
        db.select().from(payments).where(eq(payments.userId, user.id)),
        db.select().from(notifications).where(eq(notifications.userId, user.id)),
      ]);

    await logAudit(user.id, 'account.data_exported', 'user', String(user.id));

    const payload = {
      exportedAt: new Date().toISOString(),
      account: sanitizeUser(user),
      ownedClassrooms,
      memberships,
      questions: myQuestions,
      subscriptions: mySubs,
      payments: myPayments,
      notifications: myNotifications,
    };

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="virtual-class-studio-export-${user.id}.json"`,
      },
    });
  } catch (error) {
    console.error('Data export error:', error);
    return NextResponse.json({ error: 'Failed to export user data.' }, { status: 500 });
  }
}
