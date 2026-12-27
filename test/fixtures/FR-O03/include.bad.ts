import { prisma } from '@/lib/db';

// The where has no owner; the user in include and the owner in orderBy filter nothing.
export async function GET(req: Request) {
  const files = await prisma.file.findMany({
    where: { deletedAt: null },
    include: { user: true },
    orderBy: { owner: { name: 'asc' } },
  });
  return Response.json(files);
}
