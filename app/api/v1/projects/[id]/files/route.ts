// app/api/v1/projects/[id]/files/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { and, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms, projectFiles, projects } from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

function inferLanguage(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() || '';
  const map: Record<string, string> = {
    html: 'html',
    htm: 'html',
    css: 'css',
    js: 'javascript',
    jsx: 'javascript',
    ts: 'typescript',
    tsx: 'typescript',
    json: 'json',
    py: 'python',
    java: 'java',
    kt: 'kotlin',
    php: 'php',
    sql: 'sql',
    md: 'markdown',
  };
  return map[ext] || 'plaintext';
}

async function authorizeProjectEditor(projectId: number, userId: number, userRole: string) {
  const [proj] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
  if (!proj) return { error: 'Project not found.', status: 404 as const };
  const [cls] = await db
    .select()
    .from(classrooms)
    .where(eq(classrooms.id, proj.classroomId))
    .limit(1);
  if (!cls) return { error: 'Classroom not found.', status: 404 as const };

  if (cls.instructorId === userId || userRole === 'admin') {
    return { proj, cls };
  }

  const [member] = await db
    .select()
    .from(classroomMembers)
    .where(and(eq(classroomMembers.classroomId, cls.id), eq(classroomMembers.userId, userId)))
    .limit(1);

  if (member && member.membershipStatus === 'approved' && member.canEditCode) {
    return { proj, cls };
  }
  return { error: 'Read-only access: only the instructor can modify project files.', status: 403 as const };
}

const createFileSchema = z.object({
  path: z.string().trim().min(1).max(180),
  isFolder: z.boolean().default(false),
  content: z.string().max(250000).default(''),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const projectId = Number(id);
    const auth = await authorizeProjectEditor(projectId, user.id, user.role);
    if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await req.json();
    const parsed = createFileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid file data.' }, { status: 400 });
    }

    const cleanPath = parsed.data.path.replace(/^\/+|\/+$/g, '').replace(/\.\./g, '');
    if (!cleanPath) return NextResponse.json({ error: 'Invalid path.' }, { status: 400 });

    const parts = cleanPath.split('/');
    const name = parts[parts.length - 1];
    const parentPath = parts.slice(0, -1).join('/');
    const language = parsed.data.isFolder ? 'plaintext' : inferLanguage(cleanPath);

    const [created] = await db
      .insert(projectFiles)
      .values({
        projectId,
        path: cleanPath,
        name,
        isFolder: parsed.data.isFolder,
        parentPath,
        language,
        content: parsed.data.content,
      })
      .returning();

    const hub = getRealtimeHub();
    hub.broadcastToRoom(auth.cls.id, 'project:file-created', created);

    return NextResponse.json({ file: created }, { status: 201 });
  } catch (error) {
    console.error('File create error:', error);
    return NextResponse.json({ error: 'Failed to create file (path may already exist).' }, { status: 500 });
  }
}

const updateFileSchema = z.object({
  fileId: z.number().int().positive(),
  newPath: z.string().trim().min(1).max(180).optional(),
  content: z.string().max(250000).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const projectId = Number(id);
    const auth = await authorizeProjectEditor(projectId, user.id, user.role);
    if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const body = await req.json();
    const parsed = updateFileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: 'Invalid file update.' }, { status: 400 });
    }

    const updates: Partial<typeof projectFiles.$inferInsert> = { updatedAt: new Date() };
    if (parsed.data.content !== undefined) {
      updates.content = parsed.data.content;
    }
    if (parsed.data.newPath) {
      const cleanPath = parsed.data.newPath.replace(/^\/+|\/+$/g, '').replace(/\.\./g, '');
      const parts = cleanPath.split('/');
      updates.path = cleanPath;
      updates.name = parts[parts.length - 1];
      updates.parentPath = parts.slice(0, -1).join('/');
      updates.language = inferLanguage(cleanPath);
    }

    const [updated] = await db
      .update(projectFiles)
      .set(updates)
      .where(and(eq(projectFiles.id, parsed.data.fileId), eq(projectFiles.projectId, projectId)))
      .returning();

    if (!updated) return NextResponse.json({ error: 'File not found.' }, { status: 404 });

    const hub = getRealtimeHub();
    hub.broadcastToRoom(auth.cls.id, 'project:file-updated', updated);
    return NextResponse.json({ file: updated });
  } catch (error) {
    console.error('File update error:', error);
    return NextResponse.json({ error: 'Failed to update file.' }, { status: 500 });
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
    const projectId = Number(id);
    const fileId = Number(req.nextUrl.searchParams.get('fileId'));
    const auth = await authorizeProjectEditor(projectId, user.id, user.role);
    if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });

    const [deleted] = await db
      .delete(projectFiles)
      .where(and(eq(projectFiles.id, fileId), eq(projectFiles.projectId, projectId)))
      .returning();

    if (!deleted) return NextResponse.json({ error: 'File not found.' }, { status: 404 });

    const hub = getRealtimeHub();
    hub.broadcastToRoom(auth.cls.id, 'project:file-deleted', {
      fileId: deleted.id,
      path: deleted.path,
    });
    return NextResponse.json({ deleted: true, fileId: deleted.id });
  } catch (error) {
    console.error('File delete error:', error);
    return NextResponse.json({ error: 'Failed to delete file.' }, { status: 500 });
  }
}
