import { NextResponse } from 'next/server';
import { S3Client, ListObjectsV2Command } from '@aws-sdk/client-s3';

const s3 = new S3Client({});

export async function GET(req: Request) {
  const prefix = new URL(req.url).searchParams.get('user') ?? '';
  const out = await s3.send(new ListObjectsV2Command({ Bucket: process.env.BUCKET!, Prefix: `users/${prefix}/` }));
  return NextResponse.json((out.Contents ?? []).map((o) => o.Key));
}
