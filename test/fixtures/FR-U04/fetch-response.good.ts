export async function head(key: string) {
  const res = await fetch(objectUrl(key), { method: 'HEAD' });
  await s3.send(new PutObjectCommand({ Bucket: 'u', Key: key, ContentType: res.headers.get('content-type'), ContentLength: 1 }));
  return { contentType: res.headers.get('content-type') };
}
