// app/api/v1/admin/actions/route.ts
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import {
  classrooms,
  platformSettings,
  promoCodes,
  questionReplies,
  questions,
  subscriptionPlans,
  userSessions,
  users,
  userSubscriptions,
} from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  hashPassword,
  invalidateUserAuthCache,
  isAuthorizedAdmin,
  isAuthorizedAdminEmail,
  logAudit,
} from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

const adminActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('user_status'),
    userId: z.number().int().positive(),
    isSuspended: z.boolean(),
  }),
  z.object({
    action: z.literal('user_role'),
    userId: z.number().int().positive(),
    role: z.enum(['student']),
  }),
  z.object({
    action: z.literal('classroom_status'),
    classroomId: z.number().int().positive(),
    status: z.enum(['scheduled', 'live', 'paused', 'completed', 'archived', 'suspended']),
  }),
  z.object({
    action: z.literal('create_promo'),
    code: z.string().trim().min(3).max(32),
    discountPercent: z.number().int().min(1).max(100),
    maxUses: z.number().int().min(1).max(10000).optional(),
  }),
  z.object({
    action: z.literal('toggle_promo'),
    promoId: z.number().int().positive(),
    isActive: z.boolean(),
  }),
  z.object({
    action: z.literal('update_settings'),
    settings: z.record(z.string(), z.unknown()),
  }),
  z.object({
    action: z.literal('grant_plan'),
    userId: z.number().int().positive(),
    planSlug: z.enum(['free', 'starter', 'professional', 'enterprise']),
  }),
  z.object({
    action: z.literal('answer_question'),
    questionId: z.number().int().positive(),
    responseText: z.string().trim().min(1).max(2000),
    status: z.enum(['pending', 'in_progress', 'answered', 'archived']).optional(),
  }),
  z.object({
    action: z.literal('reset_user_password'),
    userId: z.number().int().positive(),
    newPassword: z.string().min(8).max(128).optional(),
  }),
]);

function generateTemporaryPassword(length = 12): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += charset[crypto.randomInt(0, charset.length)];
  }
  return out;
}

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    if (!isAuthorizedAdmin(user)) {
      return NextResponse.json(
        { error: 'Authorized administrator privileges required.' },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = adminActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid administrator action.' }, { status: 400 });
    }

    const data = parsed.data;

    switch (data.action) {
      case 'user_status': {
        const target = await db.select().from(users).where(eq(users.id, data.userId)).limit(1);
        if (target[0] && isAuthorizedAdminEmail(target[0].email)) {
          return NextResponse.json(
            { error: 'Cannot suspend the primary administrator account.' },
            { status: 400 }
          );
        }
        await db
          .update(users)
          .set({ isSuspended: data.isSuspended, updatedAt: new Date() })
          .where(eq(users.id, data.userId));
        invalidateUserAuthCache(data.userId);
        await logAudit(user.id, 'admin.user_status', 'user', String(data.userId), {
          isSuspended: data.isSuspended,
        });
        getRealtimeHub().broadcastToAdmins('admin:updated', {
          action: data.action,
          userId: data.userId,
        });
        getRealtimeHub().sendToUser(data.userId, 'account:updated', { action: data.action });
        return NextResponse.json({ ok: true });
      }
      case 'user_role': {
        const target = await db.select().from(users).where(eq(users.id, data.userId)).limit(1);
        if (target[0] && isAuthorizedAdminEmail(target[0].email)) {
          return NextResponse.json(
            { error: 'Primary administrator role cannot be changed.' },
            { status: 400 }
          );
        }
        await db
          .update(users)
          .set({ role: data.role, updatedAt: new Date() })
          .where(eq(users.id, data.userId));
        invalidateUserAuthCache(data.userId);
        await logAudit(user.id, 'admin.user_role', 'user', String(data.userId), {
          role: data.role,
        });
        getRealtimeHub().broadcastToAdmins('admin:updated', {
          action: data.action,
          userId: data.userId,
        });
        getRealtimeHub().sendToUser(data.userId, 'account:updated', { action: data.action });
        return NextResponse.json({ ok: true });
      }
      case 'classroom_status': {
        await db
          .update(classrooms)
          .set({ status: data.status, updatedAt: new Date() })
          .where(eq(classrooms.id, data.classroomId));
        const hub = getRealtimeHub();
        const statusPayload = {
          classroomId: data.classroomId,
          status: data.status,
        };
        hub.broadcastToRoom(data.classroomId, 'classroom:status-changed', statusPayload);
        hub.broadcastToAdmins('classroom:status-changed', statusPayload);
        hub.broadcastToAllStudents('classroom:status-changed', statusPayload);
        await logAudit(user.id, 'admin.classroom_status', 'classroom', String(data.classroomId), {
          status: data.status,
        });
        return NextResponse.json({ ok: true });
      }
      case 'create_promo': {
        const [promo] = await db
          .insert(promoCodes)
          .values({
            code: data.code.toUpperCase(),
            discountPercent: data.discountPercent,
            maxUses: data.maxUses || null,
          })
          .returning();
        await logAudit(user.id, 'admin.promo_created', 'promo', String(promo.id));
        getRealtimeHub().broadcastToAdmins('admin:updated', { action: data.action });
        return NextResponse.json({ promo });
      }
      case 'toggle_promo': {
        await db
          .update(promoCodes)
          .set({ isActive: data.isActive })
          .where(eq(promoCodes.id, data.promoId));
        getRealtimeHub().broadcastToAdmins('admin:updated', { action: data.action });
        return NextResponse.json({ ok: true });
      }
      case 'update_settings': {
        await db
          .insert(platformSettings)
          .values({ key: 'general', value: data.settings })
          .onConflictDoUpdate({
            target: platformSettings.key,
            set: { value: data.settings, updatedAt: new Date() },
          });
        await logAudit(user.id, 'admin.settings_updated', 'platform_settings', 'general');
        getRealtimeHub().broadcastToAdmins('admin:updated', { action: data.action });
        return NextResponse.json({ ok: true });
      }
      case 'grant_plan': {
        const [plan] = await db
          .select()
          .from(subscriptionPlans)
          .where(eq(subscriptionPlans.slug, data.planSlug))
          .limit(1);
        if (!plan) return NextResponse.json({ error: 'Plan not found.' }, { status: 404 });

        await db
          .update(userSubscriptions)
          .set({ status: 'canceled', updatedAt: new Date() })
          .where(eq(userSubscriptions.userId, data.userId));

        await db.insert(userSubscriptions).values({
          userId: data.userId,
          planId: plan.id,
          provider: 'system',
          status: 'active',
          billingCycle: 'monthly',
          currentPeriodStart: new Date(),
        });
        await logAudit(user.id, 'admin.grant_plan', 'user', String(data.userId), {
          planSlug: data.planSlug,
        });
        getRealtimeHub().broadcastToAdmins('admin:updated', {
          action: data.action,
          userId: data.userId,
        });
        getRealtimeHub().sendToUser(data.userId, 'account:updated', { action: data.action });
        return NextResponse.json({ ok: true });
      }
      case 'answer_question': {
        const [existing] = await db
          .select()
          .from(questions)
          .where(eq(questions.id, data.questionId))
          .limit(1);
        if (!existing) {
          return NextResponse.json({ error: 'Question not found.' }, { status: 404 });
        }

        const nextStatus = data.status || 'answered';
        const now = new Date();

        const [updated] = await db
          .update(questions)
          .set({
            responseText: data.responseText,
            respondedById: user.id,
            respondedAt: now,
            status: nextStatus,
          })
          .where(eq(questions.id, existing.id))
          .returning();

        const [insertedReply] = await db
          .insert(questionReplies)
          .values({
            questionId: existing.id,
            classroomId: existing.classroomId,
            authorId: user.id,
            body: data.responseText,
          })
          .returning();

        const replyPayload = {
          id: insertedReply.id,
          questionId: existing.id,
          authorId: user.id,
          authorName: user.name,
          authorRole: 'instructor',
          body: insertedReply.body,
          createdAt: insertedReply.createdAt,
        };

        await createNotification(
          existing.authorId,
          'question_answered',
          'Instructor Answered Your Question',
          `${user.name} replied: "${data.responseText.slice(0, 110)}"`,
          existing.classroomId ? `/studio/${existing.classroomId}` : '/student'
        );

        const hub = getRealtimeHub();
        const eventPayload = {
          questionId: existing.id,
          classroomId: existing.classroomId,
          responseText: data.responseText,
          status: nextStatus,
          respondedByName: user.name,
          reply: replyPayload,
        };
        hub.sendToUser(existing.authorId, 'student:question_answered', eventPayload);
        hub.broadcastToAdmins('student:question_answered', eventPayload);

        if (existing.classroomId) {
          hub.sendToClassroomInstructors(existing.classroomId, 'question:updated', updated);
          hub.sendToUser(existing.authorId, 'question:updated', updated);
          hub.sendToClassroomInstructors(existing.classroomId, 'question:reply-added', {
            questionId: existing.id,
            reply: replyPayload,
          });
          hub.sendToUser(existing.authorId, 'question:reply-added', {
            questionId: existing.id,
            reply: replyPayload,
          });
        }

        await logAudit(user.id, 'admin.answer_question', 'question', String(existing.id), {
          classroomId: existing.classroomId,
        });

        return NextResponse.json({ question: updated, reply: replyPayload });
      }
      case 'reset_user_password': {
        const [target] = await db
          .select()
          .from(users)
          .where(eq(users.id, data.userId))
          .limit(1);
        if (!target) {
          return NextResponse.json({ error: 'User not found.' }, { status: 404 });
        }
        if (isAuthorizedAdminEmail(target.email)) {
          return NextResponse.json(
            { error: 'Primary administrator credentials cannot be modified here.' },
            { status: 400 }
          );
        }

        const temporaryPassword = data.newPassword?.trim() || generateTemporaryPassword(12);
        const hashed = await hashPassword(temporaryPassword);
        const now = new Date();

        await db
          .update(users)
          .set({
            passwordHash: hashed,
            authProvider: target.authProvider === 'google' ? 'email' : target.authProvider,
            updatedAt: now,
          })
          .where(eq(users.id, target.id));

        await db
          .update(userSessions)
          .set({ revokedAt: now })
          .where(and(eq(userSessions.userId, target.id), isNull(userSessions.revokedAt)));

        invalidateUserAuthCache(target.id);
        await logAudit(user.id, 'admin.reset_user_password', 'user', String(target.id), {
          generated: !data.newPassword,
        });
        getRealtimeHub().broadcastToAdmins('admin:updated', {
          action: data.action,
          userId: target.id,
        });

        return NextResponse.json({
          ok: true,
          userId: target.id,
          userName: target.name,
          userEmail: target.email,
          temporaryPassword,
          hasPassword: true,
          credentialSummary: 'Bcrypt Hash Protected',
        });
      }
    }
  } catch (error) {
    console.error('Admin actions error:', error);
    return NextResponse.json({ error: 'Administrator action failed.' }, { status: 500 });
  }
}
