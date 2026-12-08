export async function POST(req: Request) {
  const { name, contentType } = await req.json();
  const key = `${crypto.randomUUID()}-${name}`;
  const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket: 'u', Key: key, ContentType: contentType, ContentLength: 1 }), { expiresIn: 300 });
  return Response.json({ url });
}
