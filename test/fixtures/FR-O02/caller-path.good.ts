import { createPresignedPost } from '@aws-sdk/s3-presigned-post';

// filePath comes from the caller, which may build it from the workspace (a caller may build
// [workspaceId, accessType, ...].join('/')): the key is not read, as a plain variable is not.
export async function signedUpload(fileName: string, filePath: string) {
  return createPresignedPost(s3, { Bucket: process.env.BUCKET!, Key: `${filePath}/${fileName}` });
}
