export async function actor(userId: string, workspaceId: string) {
  const m = await db.query.members.findFirst({ where: and(eq(members.userId, userId), eq(members.workspaceId, workspaceId)) });
  if (!m) return null;
  const label = m.nickname ?? 'member';
  return { userId, workspaceId, role: m.role, label };
}
