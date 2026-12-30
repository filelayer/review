// The commands the README tells a stranger to run, read from the README itself, so a command
// added to it later is a command the published-README check has to know (registration is not
// coverage: tools/check-published-readme.mjs fails on a command it has no step for).
//
// A command is a code line that runs `npx @filelayer/review` (with the variables and the backslash
// continuation before it), or the MCP configuration whose args name the package. Code is read in
// every form markdown has: indented blocks, fenced blocks and inline code spans. readmeMentions
// counts the package's commands however they are written, so a form this parser does not read
// shows up as a mention without a command (06 on PR 14: a fenced block passed unseen).

/** The commands tools/check-published-readme.mjs has a step for. */
export const CHECKED = ['scan', 'prove', 'url', 'storage', 'skill-install', 'skill-install-user-files', 'mcp-config'];

/** Each command: { kind, line, env, args } with args after `@filelayer/review`, as written. */
export function readmeCommands(readme) {
  const out = [];
  for (const { line, text } of codeLines(readme)) {
    const i = line - 1;
    const mcp = /"args"\s*:\s*\[([^\]]*"@filelayer\/review"[^\]]*)\]/.exec(text);
    if (mcp) {
      const args = [...mcp[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]);
      const command = /"command"\s*:\s*"([^"]+)"/.exec(text)?.[1];
      out.push({ kind: 'mcp-config', line: i + 1, env: {}, command, args });
      continue;
    }
    const m = /^((?:[A-Z_][A-Z0-9_]*=(?:'[^']*'|"[^"]*"|\S+)\s+)*)npx\s+@filelayer\/review\b(.*)$/.exec(text);
    if (!m) continue;
    const env = Object.fromEntries([...m[1].matchAll(/([A-Z_][A-Z0-9_]*)=('[^']*'|"[^"]*"|\S+)/g)].map(([, k, v]) => [k, v.replace(/^['"]|['"]$/g, '')]));
    const rest = m[2].replace(/\s+#.*$/, '').trim();
    const args = rest ? rest.split(/\s+/) : [];
    out.push({ kind: kindOf(args), line: i + 1, env, args });
  }
  return out;
}

// Every piece of code in the README, as { line, text }: lines of indented and fenced blocks (a
// trailing backslash joins the next line, as a shell does), and each inline code span.
function codeLines(readme) {
  const lines = readme.split('\n');
  const out = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const f = /^\s*(`{3,}|~{3,})/.exec(lines[i]);
    if (f && (!fence || f[1][0] === fence[0] && f[1].length >= fence.length)) { fence = fence ? null : f[1]; continue; }
    if (!fence && !/^ {4,}\S/.test(lines[i])) {
      for (const m of lines[i].matchAll(/(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g)) out.push({ line: i + 1, text: m[2].trim() });
      continue;
    }
    let text = lines[i].trim();
    while (/\\\s*$/.test(text) && i + 1 < lines.length) { i++; text = `${text.replace(/\\\s*$/, '')} ${lines[i].trim()}`; }
    out.push({ line: i + 1, text });
  }
  return out;
}

/** How many times the README gives a command of the package, in any form, code or prose:
 *  npx [-y] @filelayer/review, and an MCP args list that names it. Other launchers (npx --yes,
 *  bunx, pnpm dlx, pnpx, yarn dlx, npm exec [--], npx --package / -p) count as mentions too: readmeCommands reads none of them, so a
 *  README that names one fails the check rather than passing unseen (06 on PR 14). */
export function readmeMentions(readme) {
  return [...readme.matchAll(/(?:\bnpx(?:\s+(?:-y|--yes))?|\bbunx|\bpnpx|\bpnpm\s+dlx|\byarn\s+dlx|\bnpm\s+exec(?:\s+--)?|--package[=\s]|\s-p\s)\s*@filelayer\/review\b|"args"\s*:\s*\[[^\]]*"@filelayer\/review"/g)].length;
}

function kindOf(args) {
  const [first, second, third] = args;
  if (!first || first.startsWith('[') || first.startsWith('-') || first === '.') return 'scan';
  if (first === 'skill' && second === 'install') return third ? `skill-install-${third}` : 'skill-install';
  return first; // prove, url, storage, ...
}

/** The tool and prompt names the README gives for the MCP server ("tools `scan`, ...", "prompts"). */
export function readmeMcpNames(readme) {
  const flat = readme.replace(/\s+/g, ' ');
  const m = /As an MCP server \(tools ([^)]*?), and the two skills as the prompts ([^)]*?)\)/.exec(flat);
  if (!m) return null;
  const names = (s) => [...s.matchAll(/`([\w-]+)`/g)].map((x) => x[1]);
  return { tools: names(m[1]), prompts: names(m[2]) };
}
