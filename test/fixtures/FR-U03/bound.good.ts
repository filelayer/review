export async function a(key: string, size: number) {
  const post = await createPresignedPost(s3, { Bucket: 'u', Key: key, Conditions: [['content-length-range', 0, 10_000_000]] });
  const put = await getSignedUrl(s3, new PutObjectCommand({ Bucket: 'u', Key: key, ContentLength: size }), { expiresIn: 300 });
  return { post, put };
}
