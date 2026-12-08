import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { GetObjectCommand } from '@aws-sdk/client-s3';
const WEEK = 60 * 60 * 24 * 7;
export async function link(key: string) {
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: 'uploads', Key: key }), { expiresIn: WEEK });
}
