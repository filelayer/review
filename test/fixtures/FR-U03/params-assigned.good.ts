import { createPresignedPost } from '@aws-sdk/s3-presigned-post';

// The parameters are assigned above in this file and bound the size.
export async function POST() {
  const params = { Bucket: 'uploads', Key: `u/${crypto.randomUUID()}`, Conditions: [['content-length-range', 0, 10_000_000]] };
  return Response.json(await createPresignedPost(s3, params));
}
