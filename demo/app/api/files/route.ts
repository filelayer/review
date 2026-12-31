// A small upload route with three mistakes that @filelayer/review finds. It is not run: the reviewer
// reads the code, so nothing here needs a bucket or credentials.
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { auth } from '../../../lib/auth';

const s3 = new S3Client({});

// Download: the workspace comes from a header the client sets, so any signed-in user can read
// another workspace's files by changing it.
export async function GET(req: Request) {
  const session = await auth();
  if (!session) return new Response(null, { status: 401 });
  const workspaceId = req.headers.get('x-workspace-id');
  const key = `${workspaceId}/${new URL(req.url).searchParams.get('name')}`;
  const obj = await s3.send(new GetObjectCommand({ Bucket: 'uploads', Key: key }));
  return new Response(obj.Body as any);
}

// Upload: the size is not limited, and the content type is whatever the client says, so an HTML
// or SVG file can be stored as text/html and later served inline from the app's domain.
export async function POST(req: Request) {
  const { name, contentType } = await req.json();
  const key = `${crypto.randomUUID()}-${name}`;
  const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket: 'uploads', Key: key, ContentType: contentType }), { expiresIn: 300 });
  return Response.json({ url });
}
// The end-to-end job of the GitHub Action's pull request comment reads its findings in this file.
