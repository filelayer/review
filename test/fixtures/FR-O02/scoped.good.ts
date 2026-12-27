import { PutObjectCommand } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';

export async function upload(session: Session, body: Buffer) {
  await s3.send(new PutObjectCommand({
    Bucket: process.env.BUCKET,
    Key: `${session.workspaceId}/${randomUUID()}`,
    Body: body,
  }));
}
