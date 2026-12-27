import { prisma } from '@/lib/db';

export async function GET(req: Request) {
  const { workspaceId } = await requireSession(req);
  const files = await prisma.file.findMany({ where: { workspaceId, deletedAt: null } });
  return Response.json(files);
}
