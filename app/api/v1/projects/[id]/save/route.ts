// app/api/v1/projects/[id]/save/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classrooms, projectFiles, projects, projectSnapshots } from '@/src/db/schema.ts';
import { authenticateRequest } from '@/src/lib/auth-server.ts';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;
    const projectId = Number(id);
    const [proj] = await db.select().from(projects).where(eq(projects.id, projectId)).limit(1);
    if (!proj) return NextResponse.json({ error: 'Project not found.' }, { status: 404 });

    const [cls] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, proj.classroomId))
      .limit(1);
    if (!cls || (cls.instructorId !== user.id && user.role !== 'admin')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const files = await db
      .select()
      .from(projectFiles)
      .where(eq(projectFiles.projectId, projectId));

    const [snapshot] = await db
      .insert(projectSnapshots)
      .values({
        projectId,
        createdById: user.id,
        label: String(body?.label || `Checkpoint ${new Date().toISOString()}`),
        filesJson: files.filter((f) => !f.isFolder).map((f) => ({ path: f.path, content: f.content })),
      })
      .returning();

    return NextResponse.json({ snapshot });
  } catch (error) {
    console.error('Project save error:', error);
    return NextResponse.json({ error: 'Failed to save snapshot.' }, { status: 500 });
  }
}
