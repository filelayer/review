import { put } from 'idb-keyval';

// A put that is not Vercel Blob's (here a browser key-value store) writes no object in a bucket.
export async function cache(file: File) {
  await put(`files/${file.name}`, await file.arrayBuffer());
}
