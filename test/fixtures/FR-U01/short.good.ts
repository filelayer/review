// A one-day link would be wrong here: getSignedUrl(s3, cmd, { expiresIn: 86400 })
const label = "getSignedUrl(s3, cmd, { expiresIn: 86400 })";
export async function link(key: string) {
  const a = await getSignedUrl(s3, new GetObjectCommand({ Bucket: 'b', Key: key }), { expiresIn: 300 });
  const b = await supabase.storage.from('docs').createSignedUrl(key, 600);
  const [c] = await bucket.file(key).getSignedUrl({ action: 'read', expires: Date.now() + 15 * 60 * 1000 });
  const up = await getSignedUrl(s3, new PutObjectCommand({ Bucket: 'b', Key: key, ContentLength: 10 }), { expiresIn: 86400 });
  return [a, b, c, up, label];
}
