import { prisma } from './db';

// A nightly job, not a route: it may read every file.
export async function purgeTrash() {
  const old = await prisma.file.findMany({ where: { deletedAt: { lt: new Date(Date.now() - 30 * 86400_000) } } });
  for (const f of old) await remove(f.key);
}
