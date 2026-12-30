import { put } from '@vercel/blob';

export async function POST(req: Request) {
  const file = (await req.formData()).get('file') as File;
  const blob = await put(`avatars/${file.name}`, file, { access: 'public' });
  return Response.json(blob);
}
