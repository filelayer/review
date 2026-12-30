import { prisma } from '@/lib/prisma';

// The filter is a name assigned above, and it holds the team (cold pass, 30 Dec 2026).
export async function GET(req: Request, teamId: string) {
  const baseWhere = { teamId: teamId, hiddenInAllDocuments: false };
  const documents = await prisma.document.findMany({ where: baseWhere, orderBy: { createdAt: 'desc' } });
  return Response.json(documents);
}
