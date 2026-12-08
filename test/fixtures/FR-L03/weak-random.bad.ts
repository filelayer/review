export async function share(fileId: string) {
  const token = Math.random().toString(36).slice(2);
  await db.insert(shares).values({ fileId, token });
  return `/s/${token}`;
}
