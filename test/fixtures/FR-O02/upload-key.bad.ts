import { PutObjectCommand } from '@aws-sdk/client-s3';

export async function POST(req: Request) {
  const form = await req.formData();
  const file = form.get('file') as File;
  await s3.send(new PutObjectCommand({
    Bucket: process.env.BUCKET,
    Key: `uploads/${file.name}`,
    Body: Buffer.from(await file.arrayBuffer()),
  }));
}
