export async function store(key: string, body: Buffer) {
  await s3.send(new PutObjectCommand({ Bucket: process.env.BUCKET, Key: key, Body: body }));
}
