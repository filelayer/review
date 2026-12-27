import { prisma } from '@/lib/db';

export async function GET(req: Request) {
  const files = await prisma.file.findMany({ orderBy: { createdAt: 'desc' }, take: 50 });
  return Response.json(files);
}
