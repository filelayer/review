import { prisma } from '@/lib/prisma';

export async function GET(req: Request) {
  const baseWhere = { hiddenInAllDocuments: false };
  const documents = await prisma.document.findMany({ where: baseWhere });
  return Response.json(documents);
}
