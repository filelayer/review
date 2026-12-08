export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const file = await db.file.findFirst({ where: { id: params.id, ownerId: await userId() } });
  const obj = await s3.send(new GetObjectCommand({ Bucket: 'u', Key: file.key }));
  return new Response(obj.Body as any, { headers: { 'Content-Type': file.mimeType, 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff' } });
}
