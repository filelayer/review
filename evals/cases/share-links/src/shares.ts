import { randomBytes } from 'node:crypto';
import { db } from './db';

// Table shares(id, file_id, token, created_at). No expiry column, no revoked flag.
export async function createShare(userId: string, fileId: string) {
  const file = await db.file.findFirst({ where: { id: fileId, ownerId: userId } });
  if (!file) throw new Error('not_found');
  const token = randomBytes(24).toString('base64url');
  await db.share.create({ data: { fileId, token } });
  return `/s/${token}`;
}

export async function openShare(token: string) {
  const share = await db.share.findUnique({ where: { token } });
  if (!share) return null;
  return db.file.findUnique({ where: { id: share.fileId } });
}
