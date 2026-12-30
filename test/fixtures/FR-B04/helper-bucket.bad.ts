import { bucket } from '@/lib/storage';

// The GCS client lives in the app's own module; the route makes the object public (06 on PR 13).
export async function POST(req: Request) {
  const { name } = await req.json();
  await bucket.file(`avatars/${name}`).makePublic();
  return new Response(null, { status: 204 });
}
