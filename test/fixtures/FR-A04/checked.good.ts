export async function GET(req: Request) {
  const session = await auth();
  const workspaceId = req.headers.get('x-workspace-id');
  if (!(await isMember(session.user.id, workspaceId))) return new Response(null, { status: 404 });
  const obj = await s3.send(new GetObjectCommand({ Bucket: 'uploads', Key: `${workspaceId}/x` }));
  return new Response(obj.Body as any);
}
