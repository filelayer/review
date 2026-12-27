export async function GET(req: Request) {
  const rows = await db.select().from(files).where(isNull(files.deletedAt)).orderBy(files.ownerId);
  return Response.json(rows);
}
