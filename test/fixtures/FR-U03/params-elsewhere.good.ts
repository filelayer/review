import { createPresignedPost } from '@aws-sdk/s3-presigned-post';

// The parameters are built by the caller: their conditions are not read here, so nothing is raised.
export async function sign(params: Parameters<typeof createPresignedPost>[1]) {
  return createPresignedPost(s3, params);
}
