// app/api/v1/resources/upload/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { db } from '@/src/db/index.ts';
import { classroomMembers, classrooms, resources } from '@/src/db/schema.ts';
import {
  authenticateRequest,
  createNotification,
  getUserEntitlements,
  logAudit,
} from '@/src/lib/auth-server.ts';
import {
  classifyResourceType,
  isAllowedMimeType,
  saveUploadedFile,
} from '@/src/lib/storage.ts';
import { getRealtimeHub } from '@/src/lib/realtime-hub.ts';

export async function POST(req: NextRequest) {
  try {
    const user = await authenticateRequest(req);
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const formData = await req.formData();
    const file = formData.get('file');
    const classroomId = Number(formData.get('classroomId'));
    const title = String(formData.get('title') || '').trim();
    const purpose = String(formData.get('purpose') || 'resource'); // 'resource' | 'voice_note' | 'screenshot'
    const allowDownload = formData.get('allowDownload') !== 'false';

    if (!(file instanceof File) || !Number.isInteger(classroomId) || classroomId <= 0) {
      return NextResponse.json({ error: 'File and valid classroomId are required.' }, { status: 400 });
    }

    const [classroom] = await db
      .select()
      .from(classrooms)
      .where(eq(classrooms.id, classroomId))
      .limit(1);

    if (!classroom) return NextResponse.json({ error: 'Classroom not found.' }, { status: 404 });

    const isInstructor = classroom.instructorId === user.id || user.role === 'admin';
    if (!isInstructor) {
      // Students may upload voice notes or question screenshots only if approved members
      if (purpose !== 'voice_note' && purpose !== 'screenshot') {
        return NextResponse.json(
          { error: 'Only the instructor can upload teaching board resources.' },
          { status: 403 }
        );
      }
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
      if (!member) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
    }

    const mimeType = (file.type || 'application/octet-stream').split(';')[0].trim().toLowerCase();
    if (!isAllowedMimeType(mimeType)) {
      return NextResponse.json(
        { error: `Unsupported file type: ${mimeType}. Allowed: PDF, PNG, JPG, WEBP, GIF, MP4, WEBM, OGG, WAV.` },
        { status: 400 }
      );
    }

    // Enforce instructor subscription upload & storage limits
    const entitlements = await getUserEntitlements(classroom.instructorId);
    const maxBytes = entitlements.plan.maxUploadSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      return NextResponse.json(
        {
          error: `File exceeds the ${entitlements.plan.maxUploadSizeMb} MB upload limit on the ${entitlements.plan.name} plan.`,
          code: 'CAPACITY_LIMIT_REACHED',
        },
        { status: 402 }
      );
    }

    const fileMb = file.size / (1024 * 1024);
    if (entitlements.usage.storageUsedMb + fileMb > entitlements.plan.storageLimitMb) {
      return NextResponse.json(
        {
          error: `Classroom storage limit (${entitlements.plan.storageLimitMb} MB) exceeded. Upgrade plan for additional storage.`,
          code: 'CAPACITY_LIMIT_REACHED',
        },
        { status: 402 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const storagePath = await saveUploadedFile(classroomId, file.name, buffer);

    if (purpose === 'voice_note' || purpose === 'screenshot') {
      return NextResponse.json({
        storagePath,
        fileName: file.name,
        mimeType,
        sizeBytes: file.size,
      });
    }

    const resourceType = classifyResourceType(mimeType, file.name);
    const [inserted] = await db
      .insert(resources)
      .values({
        classroomId,
        uploadedById: user.id,
        title: title || file.name,
        fileName: file.name,
        mimeType,
        resourceType,
        sizeBytes: file.size,
        storagePath,
        allowDownload,
      })
      .returning();

    const members = await db
      .select()
      .from(classroomMembers)
      .where(
        and(
          eq(classroomMembers.classroomId, classroomId),
          eq(classroomMembers.membershipStatus, 'approved')
        )
      );

    for (const m of members) {
      await createNotification(
        m.userId,
        'resource_uploaded',
        'New Classroom Resource',
        `${inserted.title} was added to ${classroom.title}.`,
        `/studio/${classroomId}`
      );
    }

    const hub = getRealtimeHub();
    hub.broadcastToRoom(classroomId, 'resource:uploaded', inserted);
    await logAudit(user.id, 'resource.uploaded', 'resource', String(inserted.id), {
      classroomId,
      resourceType,
      sizeBytes: file.size,
    });

    return NextResponse.json({ resource: inserted }, { status: 201 });
  } catch (error) {
    console.error('Upload error:', error);
    return NextResponse.json({ error: 'Upload failed.' }, { status: 500 });
  }
}
