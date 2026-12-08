// Read-only walk of the folder the user gave. Never follows a symlink out of it, never opens a
// secret file, never reads past 1 MB, and never loads or runs anything from the project.
import { readdirSync, lstatSync, readFileSync } from 'node:fs';
import { join, relative, extname, basename } from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.output', '.vercel', '.turbo', '.cache', 'coverage', 'vendor', '.terraform', '__pycache__', '.venv', 'venv', 'target']);
const SECRET = [/^\.env/i, /\.(pem|key|p12|pfx|jks|keystore|crt|cer)$/i, /^id_(rsa|dsa|ecdsa|ed25519)/i, /credentials/i, /secret/i, /service[-_]?account.*\.json$/i, /\.(sqlite|sqlite3|db)$/i, /^\.npmrc$/i, /^\.netrc$/i, /\.tfstate(\.backup)?$/i, /\.tfvars$/i];
export const ANALYSED = { js: ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx'], terraform: ['.tf'], json: ['.json'], yaml: ['.yaml', '.yml'], sql: ['.sql'], firebase: ['.rules'] };
const NOT_ANALYSED = { '.py': 'Python', '.rb': 'Ruby', '.go': 'Go', '.php': 'PHP', '.java': 'Java', '.kt': 'Kotlin', '.cs': 'C#', '.rs': 'Rust', '.ex': 'Elixir', '.exs': 'Elixir', '.swift': 'Swift', '.dart': 'Dart', '.scala': 'Scala' };
const MAX = 1024 * 1024;

export function kindOf(name) {
  const ext = extname(name).toLowerCase();
  if (/\.d\.ts$/i.test(name) || /\.min\.js$/i.test(name)) return null;
  for (const [k, exts] of Object.entries(ANALYSED)) if (exts.includes(ext)) return k;
  return null;
}

export function walk(root) {
  const files = [];
  const stats = { secretSkipped: 0, tooLarge: 0, notAnalysed: {} };
  const visit = (dir) => {
    let names;
    try { names = readdirSync(dir); } catch { return; }
    for (const name of names.sort()) {
      const abs = join(dir, name);
      let st;
      try { st = lstatSync(abs); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) visit(abs); continue; }
      if (!st.isFile()) continue;
      if (SECRET.some((re) => re.test(basename(name)))) { stats.secretSkipped++; continue; }
      const kind = kindOf(name);
      if (!kind) {
        const lang = NOT_ANALYSED[extname(name).toLowerCase()];
        if (lang) stats.notAnalysed[lang] = (stats.notAnalysed[lang] ?? 0) + 1;
        continue;
      }
      if (name === 'package-lock.json' || name === 'tsconfig.json' || name.endsWith('.lock')) continue;
      if (st.size > MAX) { stats.tooLarge++; continue; }
      files.push({ rel: relative(root, abs).split('\\').join('/'), kind, text: readFileSync(abs, 'utf8') });
    }
  };
  visit(root);
  return { files, stats };
}
