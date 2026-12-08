export async function POST(request: Request) {
  const key = `${crypto.randomUUID()}`;
  const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket: 'u', Key: key, ContentType: request.headers.get('content-type'), ContentLength: 1 }), { expiresIn: 300 });
  return Response.json({ url });
}
