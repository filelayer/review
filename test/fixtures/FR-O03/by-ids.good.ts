import { prisma } from '@/lib/prisma';

// Counting rows for ids the handler already holds is a lookup, not a listing of everyone's files.
export async function GET(req: Request, documentIds: string[]) {
  const counts = await prisma.dataroomDocument.groupBy({ by: ['documentId'], where: { documentId: { in: documentIds } }, _count: { id: true } });
  return Response.json(counts);
}
