// app/api/v1/resources/[id]/file/route.ts
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms, questions, resources } from '@/src/db/schema.ts';
import { authenticateRequest, logAudit } from '@/src/lib/auth-server.ts';
import { deleteStoredFile, resolveSafeStoragePath } from '@/src/lib/storage.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { id } = await context.params;

    // Support either resource ID or question attachment lookup via ?kind=voice|screenshot
    const kind = req.nextUrl.searchParams.get('kind');
    let classroomId = 0;
    let questionAuthorId: number | null = null;
    let storagePath = '';
    let mimeType = 'application/octet-stream';
    let fileName = 'attachment';
    let allowDownload = true;

    if (kind === 'voice' || kind === 'screenshot') {
      const qId = Number(id);
      const [q] = await db.select().from(questions).where(eq(questions.id, qId)).limit(1);
      if (!q) return NextResponse.json({ error: 'Not found' }, { status: 404 });
      classroomId = q.classroomId ?? 0;
      questionAuthorId = q.authorId;
      storagePath = (kind === 'voice' ? q.voiceNotePath : q.screenshotPath) || '';
      mimeType = kind === 'voice' ? 'audio/webm' : 'image/png';
      fileName = kind === 'voice' ? `question-${q.id}.webm` : `screenshot-${q.id}.png`;
      if (!q.classroomId && q.authorId !== user.id && user.role !== 'admin') {
        return NextResponse.json({ error: 'Access denied' }, { status: 403 });
      }
    } else {
      const resId = Number(id);
      const [resRow] = await db.select().from(resources).where(eq(resources.id, resId)).limit(1);
      if (!resRow) return NextResponse.json({ error: 'Resource not found.' }, { status: 404 });
      classroomId = resRow.classroomId;
      storagePath = resRow.storagePath;
      mimeType = resRow.mimeType;
      fileName = resRow.fileName;
      allowDownload = resRow.allowDownload;
    }

    if (!storagePath) return NextResponse.json({ error: 'File missing.' }, { status: 404 });

    let isInstructor = user.role === 'admin';
    if (classroomId > 0) {
      const [cls] = await db.select().from(classrooms).where(eq(classrooms.id, classroomId)).limit(1);
      if (!cls) return NextResponse.json({ error: 'Classroom not found.' }, { status: 404 });

      isInstructor = cls.instructorId === user.id || user.role === 'admin';
      if (!isInstructor) {
        const [member] = await db
          .select()
          .from(classroomMembers)
          .where(
            and(
              eq(classroomMembers.classroomId, classroomId),
              eq(classroomMembers.userId, user.id),
              eq(classroomMembers.membershipStatus, 'approved')
            )
          )
          .limit(1);
        if (!member) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    if (
      (kind === 'voice' || kind === 'screenshot') &&
      questionAuthorId !== user.id &&
      !isInstructor
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const downloadRequested = req.nextUrl.searchParams.get('download') === '1';
    if (downloadRequested && !allowDownload && !isInstructor) {
      return NextResponse.json({ error: 'Downloads are disabled for this resource.' }, { status: 403 });
    }

    const safePath = resolveSafeStoragePath(storagePath);
    const stat = await fs.stat(safePath);
    const range = req.headers.get('range');

    const headers: Record<string, string> = {
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': `${downloadRequested ? 'attachment' : 'inline'}; filename="${fileName.replace(/"/g, '')}"`,
    };

    if (range) {
      const match = /bytes=(\d+)-(\d*)/.exec(range);
      if (match) {
        const start = parseInt(match[1], 10);
        const end = match[2] ? Math.min(parseInt(match[2], 10), stat.size - 1) : stat.size - 1;
        const chunkSize = end - start + 1;
        headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
        headers['Content-Length'] = String(chunkSize);
        const stream = createReadStream(safePath, { start, end });
        return new NextResponse(stream as unknown as ReadableStream, { status: 206, headers });
      }
    }

    headers['Content-Length'] = String(stat.size);
    const stream = createReadStream(safePath);
    return new NextResponse(stream as unknown as ReadableStream, { status: 200, headers });
  } catch (error) {
    console.error('File stream error:', error);
    return NextResponse.json({ error: 'Failed to serve file.' }, { status: 500 });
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
    const resId = Number(id);
    const [resRow] = await db.select().from(resources).where(eq(resources.id, resId)).limit(1);
    if (!resRow) return NextResponse.json({ error: 'Not found' }, { status: 404 });

    const [cls] = await db.select().from(classrooms).where(eq(classrooms.id, resRow.classroomId)).limit(1);
    if (!cls || (cls.instructorId !== user.id && user.role !== 'admin')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    await db.delete(resources).where(eq(resources.id, resId));
    await deleteStoredFile(resRow.storagePath);

    const hub = getRealtimeHub();
    hub.broadcastToRoom(cls.id, 'resource:deleted', { resourceId: resId });
    await logAudit(user.id, 'resource.deleted', 'resource', String(resId));
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error('Resource delete error:', error);
    return NextResponse.json({ error: 'Failed to delete resource.' }, { status: 500 });
  }
}
