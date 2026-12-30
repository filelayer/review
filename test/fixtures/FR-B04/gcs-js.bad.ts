import { Storage } from '@google-cloud/storage';

const storage = new Storage();
export async function publish(name: string) {
  await storage.bucket('uploads').file(name).makePublic();
}
