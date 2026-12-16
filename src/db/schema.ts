// src/db/schema.ts
import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    name: text('name').notNull(),
    role: text('role').notNull().default('student'), // 'admin' | 'instructor' | 'student'
    avatarUrl: text('avatar_url'),
    bio: text('bio').default(''),
    timezone: text('timezone').default('UTC'),
    emailVerified: boolean('email_verified').notNull().default(false),
    verificationToken: text('verification_token'),
    resetToken: text('reset_token'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at'),
    isSuspended: boolean('is_suspended').notNull().default(false),
    authProvider: text('auth_provider').notNull().default('email'), // 'email' | 'google' | 'access_code'
    loginCount: integer('login_count').notNull().default(0),
    lastLoginAt: timestamp('last_login_at'),
    notificationPrefs: jsonb('notification_prefs')
      .$type<{
        emailInvites: boolean;
        emailClassStart: boolean;
        emailQuestionReplies: boolean;
        inAppAll: boolean;
      }>()
      .default({
        emailInvites: true,
        emailClassStart: true,
        emailQuestionReplies: true,
        inAppAll: true,
      }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('users_email_idx').on(table.email), index('users_role_idx').on(table.role)]
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    userAgent: text('user_agent').default(''),
    ipAddress: text('ip_address').notNull(),
    networkIp: text('network_ip').default(''),
    revokedAt: timestamp('revoked_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('user_sessions_user_idx').on(table.userId),
    uniqueIndex('user_sessions_ip_unique_idx').on(table.ipAddress),
  ]
);

export const subscriptionPlans = pgTable('subscription_plans', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(), // 'free' | 'starter' | 'professional' | 'enterprise'
  name: text('name').notNull(),
  tagline: text('tagline').notNull().default(''),
  priceMonthlyCents: integer('price_monthly_cents').notNull().default(0),
  priceAnnualCents: integer('price_annual_cents').notNull().default(0),
  currency: text('currency').notNull().default('USD'),
  maxStudentsPerClassroom: integer('max_students_per_classroom').notNull().default(10),
  maxActiveClassrooms: integer('max_active_classrooms').notNull().default(2),
  maxSimultaneousSessions: integer('max_simultaneous_sessions').notNull().default(1),
  storageLimitMb: integer('storage_limit_mb').notNull().default(100),
  maxUploadSizeMb: integer('max_upload_size_mb').notNull().default(10),
  maxInstructors: integer('max_instructors').notNull().default(1),
  features: jsonb('features').$type<string[]>().notNull().default([]),
  isActive: boolean('is_active').notNull().default(true),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const userSubscriptions = pgTable(
  'user_subscriptions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    planId: integer('plan_id')
      .references(() => subscriptionPlans.id)
      .notNull(),
    provider: text('provider').notNull().default('system'), // 'system' | 'stripe' | 'paystack'
    providerCustomerId: text('provider_customer_id'),
    providerSubscriptionId: text('provider_subscription_id'),
    status: text('status').notNull().default('active'), // 'active' | 'past_due' | 'canceled' | 'expired'
    billingCycle: text('billing_cycle').notNull().default('monthly'),
    currentPeriodStart: timestamp('current_period_start').defaultNow(),
    currentPeriodEnd: timestamp('current_period_end'),
    gracePeriodEnd: timestamp('grace_period_end'),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('user_subs_user_idx').on(table.userId)]
);

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    subscriptionId: integer('subscription_id').references(() => userSubscriptions.id, {
      onDelete: 'set null',
    }),
    planId: integer('plan_id').references(() => subscriptionPlans.id, { onDelete: 'set null' }),
    provider: text('provider').notNull(), // 'stripe' | 'paystack'
    providerReference: text('provider_reference').notNull().unique(),
    amountCents: integer('amount_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    status: text('status').notNull().default('pending'), // 'pending' | 'succeeded' | 'failed' | 'refunded'
    invoiceNumber: text('invoice_number').notNull(),
    failureReason: text('failure_reason'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('payments_user_idx').on(table.userId)]
);

export const paymentEvents = pgTable('payment_events', {
  id: serial('id').primaryKey(),
  provider: text('provider').notNull(),
  eventId: text('event_id').notNull().unique(),
  eventType: text('event_type').notNull(),
  payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
  processedAt: timestamp('processed_at').defaultNow().notNull(),
});

export const promoCodes = pgTable('promo_codes', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  discountPercent: integer('discount_percent').notNull(),
  maxUses: integer('max_uses'),
  usedCount: integer('used_count').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  expiresAt: timestamp('expires_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const classrooms = pgTable(
  'classrooms',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull().unique(),
    instructorId: integer('instructor_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    category: text('category').notNull().default('Web Development'),
    language: text('language').notNull().default('TypeScript'),
    thumbnailColor: text('thumbnail_color').notNull().default('#8B7CFF'),
    scheduledAt: timestamp('scheduled_at').defaultNow(),
    durationMinutes: integer('duration_minutes').notNull().default(60),
    maxCapacity: integer('max_capacity').notNull().default(10),
    visibility: text('visibility').notNull().default('private'), // 'public' | 'private' | 'unlisted'
    requireApproval: boolean('require_approval').notNull().default(false),
    accessCode: text('access_code'),
    status: text('status').notNull().default('scheduled'), // 'scheduled' | 'live' | 'paused' | 'completed' | 'archived' | 'suspended'
    recordingConsentEnabled: boolean('recording_consent_enabled').notNull().default(false),
    reportCount: integer('report_count').notNull().default(0),
    startedAt: timestamp('started_at'),
    endedAt: timestamp('ended_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('classrooms_instructor_idx').on(table.instructorId),
    index('classrooms_status_idx').on(table.status),
  ]
);

export const classroomInvitations = pgTable(
  'classroom_invitations',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id')
      .references(() => classrooms.id, { onDelete: 'cascade' })
      .notNull(),
    token: text('token').notNull().unique(),
    createdById: integer('created_by_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    maxUses: integer('max_uses'),
    usedCount: integer('used_count').notNull().default(0),
    expiresAt: timestamp('expires_at'),
    revokedAt: timestamp('revoked_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('invitations_classroom_idx').on(table.classroomId)]
);

export const classroomMembers = pgTable(
  'classroom_members',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id')
      .references(() => classrooms.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('student'),
    membershipStatus: text('membership_status').notNull().default('approved'), // 'pending' | 'approved' | 'rejected' | 'removed'
    micAllowed: boolean('mic_allowed').notNull().default(false),
    canEditCode: boolean('can_edit_code').notNull().default(false),
    questionAllowed: boolean('question_allowed').notNull().default(true),
    isOnline: boolean('is_online').notNull().default(false),
    attendanceStatus: text('attendance_status').notNull().default('registered'), // 'registered' | 'present' | 'late' | 'absent'
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('classroom_member_unique_idx').on(table.classroomId, table.userId),
    index('classroom_members_user_idx').on(table.userId),
  ]
);

export const classroomSessions = pgTable(
  'classroom_sessions',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id')
      .references(() => classrooms.id, { onDelete: 'cascade' })
      .notNull(),
    startedById: integer('started_by_id')
      .references(() => users.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('live'), // 'live' | 'paused' | 'completed'
    summary: text('summary').default(''),
    peakParticipants: integer('peak_participants').notNull().default(1),
    recordingUrl: text('recording_url'),
    startedAt: timestamp('started_at').defaultNow().notNull(),
    endedAt: timestamp('ended_at'),
  },
  (table) => [index('classroom_sessions_classroom_idx').on(table.classroomId)]
);

export const projects = pgTable('projects', {
  id: serial('id').primaryKey(),
  classroomId: integer('classroom_id')
    .references(() => classrooms.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  name: text('name').notNull().default('Classroom Workspace'),
  framework: text('framework').notNull().default('web'),
  activeFilePath: text('active_file_path').notNull().default('index.html'),
  yjsStateBase64: text('yjs_state_base64'),
  previewUrl: text('preview_url'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projectFiles = pgTable(
  'project_files',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    path: text('path').notNull(),
    name: text('name').notNull(),
    isFolder: boolean('is_folder').notNull().default(false),
    parentPath: text('parent_path').notNull().default(''),
    language: text('language').notNull().default('plaintext'),
    content: text('content').notNull().default(''),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('project_file_path_idx').on(table.projectId, table.path)]
);

export const projectSnapshots = pgTable('project_snapshots', {
  id: serial('id').primaryKey(),
  projectId: integer('project_id')
    .references(() => projects.id, { onDelete: 'cascade' })
    .notNull(),
  createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
  label: text('label').notNull(),
  filesJson: jsonb('files_json').$type<Array<{ path: string; content: string }>>().notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const resources = pgTable(
  'resources',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id')
      .references(() => classrooms.id, { onDelete: 'cascade' })
      .notNull(),
    uploadedById: integer('uploaded_by_id')
      .references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    resourceType: text('resource_type').notNull(), // 'pdf' | 'image' | 'video' | 'gif' | 'other'
    sizeBytes: integer('size_bytes').notNull(),
    storagePath: text('storage_path').notNull(),
    allowDownload: boolean('allow_download').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('resources_classroom_idx').on(table.classroomId)]
);

export const boardStates = pgTable('board_states', {
  id: serial('id').primaryKey(),
  classroomId: integer('classroom_id')
    .references(() => classrooms.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  activeResourceId: integer('active_resource_id').references(() => resources.id, {
    onDelete: 'set null',
  }),
  currentPage: integer('current_page').notNull().default(1),
  totalPages: integer('total_pages').notNull().default(1),
  zoomLevel: integer('zoom_level').notNull().default(100),
  fitMode: text('fit_mode').notNull().default('contain'),
  videoTimeSeconds: integer('video_time_seconds').notNull().default(0),
  videoPlaying: boolean('video_playing').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const questionPermissions = pgTable('question_permissions', {
  id: serial('id').primaryKey(),
  classroomId: integer('classroom_id')
    .references(() => classrooms.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  writtenEnabled: boolean('written_enabled').notNull().default(true),
  voiceEnabled: boolean('voice_enabled').notNull().default(true),
  windowMode: text('window_mode').notNull().default('open'), // 'open' | 'timed' | 'closed' | 'selective'
  windowExpiresAt: timestamp('window_expires_at'),
  durationSeconds: integer('duration_seconds').notNull().default(300),
  allowedUserIds: jsonb('allowed_user_ids').$type<number[]>().notNull().default([]),
  historyJson: jsonb('history_json')
    .$type<Array<{ mode: string; written: boolean; voice: boolean; timestamp: string; durationSeconds?: number }>>()
    .notNull()
    .default([]),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const questions = pgTable(
  'questions',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'cascade',
    }),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull().default('written'), // 'written' | 'voice'
    title: text('title').default(''),
    body: text('body').default(''),
    fileRef: text('file_ref').default(''),
    screenshotPath: text('screenshot_path'),
    voiceNotePath: text('voice_note_path'),
    voiceDurationSeconds: integer('voice_duration_seconds').default(0),
    status: text('status').notNull().default('pending'), // 'pending' | 'in_progress' | 'answered' | 'archived'
    isPinned: boolean('is_pinned').notNull().default(false),
    responseText: text('response_text'),
    respondedById: integer('responded_by_id').references(() => users.id, { onDelete: 'set null' }),
    respondedAt: timestamp('responded_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('questions_classroom_idx').on(table.classroomId)]
);

export const questionReplies = pgTable(
  'question_replies',
  {
    id: serial('id').primaryKey(),
    questionId: integer('question_id')
      .references(() => questions.id, { onDelete: 'cascade' })
      .notNull(),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'cascade',
    }),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('question_replies_question_idx').on(table.questionId),
    index('question_replies_classroom_idx').on(table.classroomId),
  ]
);

export const reactions = pgTable(
  'reactions',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'cascade',
    }),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(), // 'like' | 'applause' | 'understanding' | 'clarification' | 'raise_hand'
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('reactions_classroom_idx').on(table.classroomId)]
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id')
      .references(() => classrooms.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    message: text('message').notNull(),
    messageType: text('message_type').notNull().default('message'), // 'message' | 'question' | 'announcement'
    replyToId: integer('reply_to_id'),
    isAnnouncement: boolean('is_announcement').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('chat_classroom_idx').on(table.classroomId)]
);

export const chatReactions = pgTable(
  'chat_reactions',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id')
      .references(() => classrooms.id, { onDelete: 'cascade' })
      .notNull(),
    chatMessageId: integer('chat_message_id')
      .references(() => chatMessages.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    emoji: text('emoji').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('chat_reaction_unique_idx').on(table.chatMessageId, table.userId, table.emoji),
    index('chat_reactions_classroom_idx').on(table.classroomId),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    link: text('link'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_user_idx').on(table.userId)]
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: text('target_id'),
    details: jsonb('details').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_actor_idx').on(table.actorId)]
);

export const platformSettings = pgTable('platform_settings', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  value: jsonb('value').$type<Record<string, unknown>>().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const assignments = pgTable(
  'assignments',
  {
    id: serial('id').primaryKey(),
    classroomId: integer('classroom_id').references(() => classrooms.id, {
      onDelete: 'set null',
    }),
    createdById: integer('created_by_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    instructions: text('instructions').notNull(),
    assignmentType: text('assignment_type').notNull().default('coding'), // 'coding' | 'written' | 'project'
    language: text('language').notNull().default('JavaScript'),
    starterCode: text('starter_code').notNull().default(''),
    dueAt: timestamp('due_at'),
    maxScore: integer('max_score').notNull().default(100),
    status: text('status').notNull().default('published'), // 'published' | 'draft' | 'closed'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('assignments_classroom_idx').on(table.classroomId),
    index('assignments_creator_idx').on(table.createdById),
    index('assignments_status_idx').on(table.status),
  ]
);

export const assignmentSubmissions = pgTable(
  'assignment_submissions',
  {
    id: serial('id').primaryKey(),
    assignmentId: integer('assignment_id')
      .references(() => assignments.id, { onDelete: 'cascade' })
      .notNull(),
    studentId: integer('student_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    content: text('content').notNull().default(''),
    codeAnswer: text('code_answer').notNull().default(''),
    notes: text('notes').notNull().default(''),
    status: text('status').notNull().default('draft'), // 'draft' | 'submitted' | 'graded'
    score: integer('score'),
    feedback: text('feedback'),
    submittedAt: timestamp('submitted_at'),
    gradedAt: timestamp('graded_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('assignment_submission_unique_idx').on(table.assignmentId, table.studentId),
    index('assignment_submissions_assignment_idx').on(table.assignmentId),
    index('assignment_submissions_student_idx').on(table.studentId),
  ]
);

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  classrooms: many(classrooms),
  memberships: many(classroomMembers),
  subscriptions: many(userSubscriptions),
  notifications: many(notifications),
  assignmentsCreated: many(assignments),
  assignmentSubmissions: many(assignmentSubmissions),
}));

export const classroomsRelations = relations(classrooms, ({ one, many }) => ({
  instructor: one(users, { fields: [classrooms.instructorId], references: [users.id] }),
  members: many(classroomMembers),
  invitations: many(classroomInvitations),
  sessions: many(classroomSessions),
  project: one(projects),
  resources: many(resources),
  questions: many(questions),
  assignments: many(assignments),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  classroom: one(classrooms, { fields: [projects.classroomId], references: [classrooms.id] }),
  files: many(projectFiles),
  snapshots: many(projectSnapshots),
}));

export const assignmentsRelations = relations(assignments, ({ one, many }) => ({
  classroom: one(classrooms, { fields: [assignments.classroomId], references: [classrooms.id] }),
  createdBy: one(users, { fields: [assignments.createdById], references: [users.id] }),
  submissions: many(assignmentSubmissions),
}));

export const assignmentSubmissionsRelations = relations(assignmentSubmissions, ({ one }) => ({
  assignment: one(assignments, {
    fields: [assignmentSubmissions.assignmentId],
    references: [assignments.id],
  }),
  student: one(users, {
    fields: [assignmentSubmissions.studentId],
    references: [users.id],
  }),
}));

