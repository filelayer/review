import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { db } from './db';
import { requireSession } from './session';

const s3 = new S3Client({});

export async function downloadUrl(req: Request, fileId: string) {
  const session = await requireSession(req);
  const file = await db.file.findFirst({
    where: { id: fileId, workspace: { members: { some: { userId: session.userId } } } },
  });
  if (!file) return new Response(null, { status: 404 });
  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: 'uploads', Key: file.key, ResponseContentDisposition: 'attachment' }), { expiresIn: 300 });
  return Response.json({ url });
}
