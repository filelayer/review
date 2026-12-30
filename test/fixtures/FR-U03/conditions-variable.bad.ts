import { createPresignedPost } from '@aws-sdk/s3-presigned-post';

export async function signedUpload(key: string) {
  const conditions = [['starts-with', '$Content-Type', 'image/']];
  return createPresignedPost(s3, { Bucket: 'uploads', Key: key, Conditions: conditions, Expires: 120 });
}
