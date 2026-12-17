// MCP server over stdio (JSON-RPC 2.0, one message per line). No dependencies, no network of its
// own: scan reads the folder it is given; prove reaches only the app its config names, through
// src/net/client.js, with sessions from this process's environment.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { scan } from '../scan/index.js';
import { prove, loadConfig } from '../prove/index.js';
import { RULES, ruleById } from '../rules/registry.js';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const SKILL = () => readFileSync(new URL('../../skills/file-review/SKILL.md', import.meta.url), 'utf8');

export const TOOLS = [
  { name: 'scan', description: 'Read the code in a folder and report file-security findings (buckets, signed URLs, CORS, share tokens, content types, workspace taken from the request). Read-only; sends nothing anywhere. Returns the JSON report: findings are confirmed or suspected, each with file, line and fix.',
    inputSchema: { type: 'object', properties: { dir: { type: 'string', description: 'Folder to read (absolute, or relative to the server\'s working folder)' }, only: { type: 'array', items: { type: 'string' }, description: 'Rule ids to run, e.g. ["FR-U01"]' } }, required: ['dir'] } },
  { name: 'prove', description: 'Check the running app with two real sessions, as described in a review.prove.json file: can user B, or nobody, read or list user A\'s files, does a revoked link stop, is a foreign origin allowed with credentials. Sessions are read from the environment variables the config names, never from arguments. Sends only GET, HEAD and OPTIONS unless the config allows writes, and only to the app.',
    inputSchema: { type: 'object', properties: { config: { type: 'string', description: 'Path to review.prove.json' } }, required: ['config'] } },
  { name: 'list_rules', description: 'List every rule: id, severity, what it can claim (confirmed or suspected), which form raises it, title.', inputSchema: { type: 'object', properties: {} } },
  { name: 'explain_rule', description: 'Explain one rule: why it matters, when it is not a problem, how to fix it.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
];

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

export async function handle(msg, options = {}) {
  const { id, method, params = {} } = msg;
  const reply = (result) => (id === undefined ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, message) => (id === undefined ? null : { jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize':
      return reply({ protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {}, prompts: {} }, serverInfo: { name: pkg.name, version: pkg.version }, instructions: 'File-security review for any app. Made by Filelayer (https://filelayer.dev), free and open source. Sends nothing anywhere.' });
    case 'notifications/initialized': return null;
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS });
    case 'prompts/list': return reply({ prompts: [{ name: 'file-review', description: 'Review how this app handles its users\' files and report who can read, change or delete files that are not theirs.' }] });
    case 'prompts/get':
      if (params.name !== 'file-review') return fail(-32602, `unknown prompt ${params.name}`);
      return reply({ description: 'File review', messages: [{ role: 'user', content: { type: 'text', text: SKILL() } }] });
    case 'tools/call': {
      const a = params.arguments ?? {};
      try {
        if (params.name === 'scan') {
          if (typeof a.dir !== 'string') return reply(text('dir is required', true));
          return reply(text(JSON.stringify(scan(resolve(options.cwd ?? process.cwd(), a.dir), { only: a.only }), null, 2)));
        }
        if (params.name === 'prove') {
          if (typeof a.config !== 'string') return reply(text('config is required', true));
          const report = await prove(loadConfig(resolve(options.cwd ?? process.cwd(), a.config)), { env: options.env ?? process.env, fetchImpl: options.fetchImpl });
          return reply(text(JSON.stringify(report, null, 2)));
        }
        if (params.name === 'list_rules') return reply(text(JSON.stringify(RULES.map(({ id: rid, severity, claims, detector, title }) => ({ id: rid, severity, claims, detector, title })), null, 2)));
        if (params.name === 'explain_rule') {
          const r = ruleById(String(a.id ?? '').toUpperCase());
          return r ? reply(text(JSON.stringify(r, null, 2))) : reply(text(`unknown rule ${a.id}`, true));
        }
        return fail(-32602, `unknown tool ${params.name}`);
      } catch (e) {
        return reply(text(e.message, true));
      }
    }
    default:
      return fail(-32601, `method not found: ${method}`);
  }
}

export function serve(input = process.stdin, output = process.stdout) {
  // One message at a time, answered in the order received; closing stdin waits for the last answer.
  const rl = createInterface({ input, terminal: false });
  let queue = Promise.resolve();
  rl.on('line', (line) => {
    if (!line.trim()) return;
    queue = queue.then(async () => {
      let msg;
      try { msg = JSON.parse(line); } catch { output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n'); return; }
      const res = await handle(msg);
      if (res) output.write(JSON.stringify(res) + '\n');
    });
  });
  return new Promise((r) => rl.on('close', () => queue.then(r)));
}
