export async function uploadForm(key: string) {
  return createPresignedPost(s3, { Bucket: 'uploads', Key: key, Conditions: [['starts-with', '$Content-Type', 'image/']], Expires: 600 });
}
