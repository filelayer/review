import { NextResponse } from 'next/server';
import { S3Client, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { auth } from '@/lib/auth';

const s3 = new S3Client({});

export async function DELETE(_req: Request, { params }: { params: { key: string } }) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  await s3.send(new DeleteObjectCommand({ Bucket: process.env.BUCKET!, Key: decodeURIComponent(params.key) }));
  return new NextResponse(null, { status: 204 });
}
