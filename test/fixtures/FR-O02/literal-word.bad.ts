import { PutObjectCommand } from '@aws-sdk/client-s3';

// "user" in the literal part is the same for every user: it says nothing of whose the object is.
export async function POST(req: Request) {
  const file = (await req.formData()).get('file') as File;
  await s3.send(new PutObjectCommand({
    Bucket: process.env.BUCKET,
    Key: `user-uploads/${file.name}`,
    Body: Buffer.from(await file.arrayBuffer()),
  }));
}
