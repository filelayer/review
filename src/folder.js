// scan reads a folder. Given a file, it read nothing and reported "0 files" as a clean result, so a
// file stops here with the folder to give instead. Kept out of src/scan, which does not change.
import { statSync } from 'node:fs';
import { dirname } from 'node:path';
import { UsageError } from './scan/index.js';

export function requireFolder(dir) {
  let st;
  try { st = statSync(dir); } catch { return; } // scan says "no such folder" itself
  if (!st.isDirectory()) throw new UsageError(`${dir} is a file, and scan reads a folder: give the folder that holds it, ${dirname(dir)}`);
}
