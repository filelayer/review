import axios from 'axios';
import { put } from '@vercel/blob';

// An HTTP client's put sends a request to the app's API; it writes no object (cold pass,
// 30 Dec 2026), even in a file that also uses Vercel Blob and with the file's name in the path.
export function rename(file: File, data: object) {
  return axios.put(`/api/files/${file.name}`, data);
}
export async function store(workspaceId: string, file: File) {
  return put(`${workspaceId}/${crypto.randomUUID()}`, file, { access: 'public' });
}
