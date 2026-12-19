// Where a scanned folder sits in its repository. Code scanning reads every path in a SARIF report
// from the root of the repository, and scan names files from the folder it was given, so a report on
// apps/web has to say apps/web/route.js.
import { realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import { UsageError } from './scan/index.js';

const folder = (dir) => {
  let real;
  try { real = realpathSync(dir || '.'); } catch { throw new UsageError(`no such folder: ${dir}`); }
  if (!statSync(real).isDirectory()) throw new UsageError(`not a folder: ${dir}`);
  return real;
};
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };

// The path of dir from the repository that holds it, with / and no slash at either end; '' for the
// repository itself. The repository is the nearest folder with a .git folder, looking up from dir and
// no higher than root; root itself when there is none (a checkout without git has no .git, and the
// .git of a submodule is a file). Links are resolved, because git knows a file by its real path.
export function pathInRepository(dir, root) {
  const top = folder(root); const at = folder(dir);
  const down = relative(top, at);
  if (down === '..' || down.startsWith(`..${sep}`) || isAbsolute(down)) throw new UsageError(`${dir} is outside ${root}: code scanning cannot show files that are not in the repository`);
  let repo = top;
  for (let d = at; d !== top; d = dirname(d)) if (isDir(join(d, '.git'))) { repo = d; break; }
  return relative(repo, at).split(sep).join('/');
}

// Code scanning keeps one report per category, and a new one replaces the last. So each folder has its
// own unless the user names one. The id ends in a slash, as GitHub writes a category in a report.
export const categoryId = (category, inRepository) => {
  const own = (category ?? '').trim().replace(/\/+$/, '');
  return `${own || ['filelayer-review', inRepository].filter(Boolean).join('/')}/`;
};
