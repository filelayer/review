export async function GET(req: Request) {
  const user = await currentUser(req);
  const rows = await db.select().from(files).where(eq(files.ownerId, user.id));
  return Response.json(rows);
}
