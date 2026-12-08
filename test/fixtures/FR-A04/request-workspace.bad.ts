export async function GET(req: Request) {
  const session = await auth();
  if (!session) return new Response(null, { status: 401 });
  const workspaceId = req.headers.get('x-workspace-id');
  const key = `${workspaceId}/${new URL(req.url).searchParams.get('name')}`;
  const obj = await s3.send(new GetObjectCommand({ Bucket: 'uploads', Key: key }));
  return new Response(obj.Body as any);
}
