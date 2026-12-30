import { prisma } from '@/lib/prisma';

// A listing filtered only by a parent's id from the request is still reported: whether the route
// checked who may see that folder is not read (06 on PR 13).
export async function GET(req: Request) {
  const folderId = new URL(req.url).searchParams.get('folderId')!;
  const files = await prisma.file.findMany({ where: { folderId } });
  return Response.json(files);
}
