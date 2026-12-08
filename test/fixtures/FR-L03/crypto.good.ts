import { randomBytes } from 'node:crypto';
export async function share(fileId: string) {
  const token = randomBytes(24).toString('base64url');
  const jitter = Math.random() * 100;
  return { token, jitter };
}
