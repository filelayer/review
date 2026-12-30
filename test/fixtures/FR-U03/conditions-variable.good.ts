import { createPresignedPost } from '@aws-sdk/s3-presigned-post';

// The conditions are a name assigned above, with the size bound in it (cold pass, 30 Dec 2026).
export async function signedUpload(key: string, maxSize?: number) {
  const postConditions: [string, number, number][] | undefined = maxSize
    ? [['content-length-range', 0, maxSize]]
    : undefined;
  return createPresignedPost(s3, { Bucket: 'uploads', Key: key, Conditions: postConditions, Expires: 120 });
}
