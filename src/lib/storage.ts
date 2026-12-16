// src/lib/storage.ts
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const STORAGE_ROOT = path.resolve(process.cwd(), '.vcs-storage', 'uploads');

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'audio/webm',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'text/plain',
  'text/markdown',
]);

export function classifyResourceType(mimeType: string, fileName: string): 'pdf' | 'image' | 'video' | 'gif' | 'other' {
  const lower = mimeType.toLowerCase();
  const ext = path.extname(fileName).toLowerCase();
  if (lower === 'application/pdf' || ext === '.pdf') return 'pdf';
  if (lower === 'image/gif' || ext === '.gif') return 'gif';
  if (lower.startsWith('image/')) return 'image';
  if (lower.startsWith('video/')) return 'video';
  return 'other';
}

export function isAllowedMimeType(mimeType: string): boolean {
  const base = mimeType.split(';')[0].trim().toLowerCase();
  return ALLOWED_MIME_TYPES.has(base);
}

export function sanitizeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'upload.bin';
}

export async function saveUploadedFile(
  classroomId: number,
  originalName: string,
  buffer: Buffer
): Promise<string> {
  const safeName = sanitizeFileName(originalName);
  const subDir = path.resolve(STORAGE_ROOT, String(classroomId));
  if (!subDir.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Invalid storage directory.');
  }
  await fs.mkdir(subDir, { recursive: true });
  const uniqueName = `${crypto.randomUUID()}-${safeName}`;
  const fullPath = path.resolve(subDir, uniqueName);
  if (!fullPath.startsWith(subDir + path.sep)) {
    throw new Error('Invalid file path.');
  }
  await fs.writeFile(fullPath, buffer);
  return path.relative(STORAGE_ROOT, fullPath);
}

export function resolveSafeStoragePath(relativeStoragePath: string): string {
  const resolved = path.resolve(STORAGE_ROOT, relativeStoragePath);
  if (!resolved.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Access denied: path outside storage boundary.');
  }
  return resolved;
}

export async function deleteStoredFile(relativeStoragePath: string): Promise<void> {
  try {
    const safePath = resolveSafeStoragePath(relativeStoragePath);
    await fs.unlink(safePath);
  } catch {
    // Ignore missing files on cleanup
  }
}
