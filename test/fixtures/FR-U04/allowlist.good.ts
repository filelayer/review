const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'application/pdf'];
export async function POST(req: Request) {
  const { name, contentType } = await req.json();
  if (!ALLOWED_TYPES.includes(contentType)) return new Response(null, { status: 415 });
  const url = await getSignedUrl(s3, new PutObjectCommand({ Bucket: 'u', Key: name, ContentType: contentType, ContentLength: 1 }), { expiresIn: 300 });
  return Response.json({ url });
}
