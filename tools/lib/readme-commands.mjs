// The commands the README tells a stranger to run, read from the README itself, so a command
// added to it later is a command the published-README check has to know (registration is not
// coverage: tools/check-published-readme.mjs fails on a command it has no step for).
//
// A command is an indented code line that runs `npx @filelayer/review` (with the variables and
// the backslash continuation before it), or the MCP configuration whose args name the package.

/** The commands tools/check-published-readme.mjs has a step for. */
export const CHECKED = ['scan', 'prove', 'url', 'storage', 'skill-install', 'skill-install-user-files', 'mcp-config'];

/** Each command: { kind, line, env, args } with args after `@filelayer/review`, as written. */
export function readmeCommands(readme) {
  const lines = readme.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^ {4,}\S/.test(lines[i])) continue;
    let text = lines[i].trim();
    // VAR=... \ on the line before the npx line: join them as one command.
    while (/\\\s*$/.test(text) && i + 1 < lines.length) { i++; text = `${text.replace(/\\\s*$/, '')} ${lines[i].trim()}`; }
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
