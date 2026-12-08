#!/usr/bin/env node
// npx @filelayer/review: the CLI form. Reads only the folder it is given and sends nothing
// anywhere, except to the app under test when the user runs `prove` against it.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderRules } from './report.js';
import { ruleById } from './rules/registry.js';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const HELP = `${pkg.name} ${pkg.version}
Made by Filelayer (https://filelayer.dev). Free and open source, Apache-2.0.

Reviews how an app handles its users' files: who can read or write whose files,
buckets, signed and public URLs, link expiry and revocation, CORS, and content
types served inline. Any app, any stack. Sends nothing anywhere.

Usage:
  filelayer-review rules             list every rule
  filelayer-review explain <id>      what a rule detects, why it matters, how to fix it
  filelayer-review scan [dir]        read the code in dir (not ready yet)
  filelayer-review prove <config>    two real sessions against the running app (not ready yet)
  filelayer-review --version
`;

export async function main(argv, io = { out: process.stdout, err: process.stderr }) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') { io.out.write(HELP); return 0; }
  if (cmd === '--version' || cmd === '-v') { io.out.write(`${pkg.version}\n`); return 0; }
  if (cmd === 'rules') { io.out.write(renderRules()); return 0; }
  if (cmd === 'explain') {
    const r = ruleById(String(rest[0] ?? '').toUpperCase());
    if (!r) { io.err.write(`unknown rule: ${rest[0] ?? ''}\n`); return 2; }
    io.out.write(`${r.id} ${r.title}\nseverity: ${r.severity}; can claim: ${r.claims}; raised by: ${r.detector.join(', ')}\n\nWhy it matters: ${r.why}\nWhen it is not a problem: ${r.falsePositives}\nFix: ${r.fix}\n`);
    return 0;
  }
  if (cmd === 'scan' || cmd === 'prove') { io.err.write(`${cmd} is not implemented yet in ${pkg.version}.\n`); return 2; }
  io.err.write(`unknown command: ${cmd}\n\n${HELP}`);
  return 2;
}

const invoked = (() => { try { return realpathSync(process.argv[1] ?? '') === fileURLToPath(import.meta.url); } catch { return false; } })();
if (invoked) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
