export async function put(key: string, body: Buffer, contentType: string) {
  const obj = await s3.send(new GetObjectCommand({ Bucket: 'u', Key: key }));
  return { url: signed(key), method: 'PUT', headers: { 'content-length': String(body.length), 'content-type': contentType }, obj };
}
