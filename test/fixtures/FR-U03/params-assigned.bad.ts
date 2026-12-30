import { createPresignedPost } from '@aws-sdk/s3-presigned-post';

// The parameters are assigned above in this file, and their conditions bound no size (06 on PR 13).
export async function POST() {
  const params = { Bucket: 'uploads', Key: `u/${crypto.randomUUID()}`, Conditions: [['starts-with', '$Content-Type', 'image/']] };
  return Response.json(await createPresignedPost(s3, params));
}
