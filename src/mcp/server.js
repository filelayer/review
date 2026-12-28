// MCP server over stdio (JSON-RPC 2.0, one message per line). No dependencies, no network of its
// own: scan reads the folder it is given; prove reaches only the app its config names, through
// src/net/client.js, with sessions from this process's environment.
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { scan, UsageError } from '../scan/index.js';
import { requireFolder } from '../folder.js';
import { prove, loadConfig } from '../prove/index.js';
import { RULES, ruleById } from '../rules/registry.js';
import { suggestionFor } from '../report.js';
import { skillNames, readSkill, SKILL_INFO } from '../skills.js';

const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
// One prompt per skill in skills/ (see src/skills.js), described from the one table there.
const prompts = () => skillNames().map((name) => ({ name, title: SKILL_INFO[name]?.title ?? name, description: SKILL_INFO[name]?.description ?? `The ${name} Agent Skill.` }));

// Paths given by the agent must stay inside the folder the server was started in (finding T3-3).
function inside(root, p, file = false) {
  try {
    const base = realpathSync(root);
    const real = realpathSync(resolve(base, p));
    return real === base && !file ? real : real.startsWith(base + sep) ? real : null;
  } catch { return null; }
}

export const TOOLS = [
  { name: 'scan', description: 'Read the code in a folder and report file-security findings (buckets, signed URLs, CORS, share tokens, content types, workspace taken from the request). Read-only; makes no network requests. Returns the JSON report: findings are confirmed or suspected, each with file, line and fix.',
    inputSchema: { type: 'object', properties: { dir: { type: 'string', description: 'Folder to read: the server\'s working folder or a folder inside it' }, only: { type: 'array', items: { type: 'string' }, description: 'Rule ids to run, e.g. ["FR-U01"]' } }, required: ['dir'] } },
  { name: 'prove', description: 'Check the running app with two real sessions, as described in a review.prove.json file: can user B, or nobody, read or list user A\'s files, does a revoked link stop, is a foreign origin allowed with credentials. Sessions are read only from REVIEW_SESSION_* environment variables of this server. The app must run on this machine or at an origin the user listed in REVIEW_PROVE_ORIGINS when starting the server; the config cannot widen that. Sends only GET, HEAD and OPTIONS unless the config allows writes. Returns statuses, sizes and hashes, never response bodies.',
    inputSchema: { type: 'object', properties: { config: { type: 'string', description: 'Path to review.prove.json, inside the server\'s working folder' } }, required: ['config'] } },
  { name: 'list_rules', description: 'List every rule: id, severity, what it can claim (confirmed or suspected), which form raises it, title.', inputSchema: { type: 'object', properties: {} } },
  { name: 'explain_rule', description: 'Explain one rule: why it matters, when it is not a problem, how to fix it.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
];

const text = (t, isError = false) => ({ content: [{ type: 'text', text: t }], ...(isError ? { isError: true } : {}) });

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

export async function handle(msg, options = {}) {
  // A message that is not a JSON object is an invalid request, answered with id null (JSON-RPC 2.0).
  if (!isObject(msg)) return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'invalid request: a message must be a JSON object' } };
  const { id, method } = msg;
  const reply = (result) => (id === undefined ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, message) => (id === undefined ? null : { jsonrpc: '2.0', id, error: { code, message } });
  if (msg.params !== undefined && !isObject(msg.params)) return fail(-32602, 'invalid params: params must be an object');
  const params = msg.params ?? {};
  switch (method) {
    case 'initialize':
      return reply({ protocolVersion: params.protocolVersion ?? '2025-06-18', capabilities: { tools: {}, prompts: {} }, serverInfo: { name: pkg.name, version: pkg.version }, instructions: 'File-security review for any app. Made by Filelayer (https://filelayer.dev), free and open source. No telemetry. Only prove uses the network, to reach the app under test.' });
    case 'notifications/initialized': return null;
    case 'ping': return reply({});
    case 'tools/list': return reply({ tools: TOOLS });
    case 'prompts/list': return reply({ prompts: prompts().map(({ name, description }) => ({ name, description })) });
    case 'prompts/get': {
      const p = prompts().find((x) => x.name === params.name);
      if (!p) return fail(-32602, `unknown prompt ${params.name}`);
      return reply({ description: p.title, messages: [{ role: 'user', content: { type: 'text', text: readSkill(p.name) } }] });
    }
    case 'tools/call': {
      const a = params.arguments ?? {};
      try {
        if (params.name === 'scan') {
          if (typeof a.dir !== 'string') return reply(text('dir is required', true));
          const target = inside(options.cwd ?? process.cwd(), a.dir);
          if (!target) return reply(text('dir must be the server\'s working folder or a folder inside it', true));
          try { requireFolder(target); } catch (e) { if (e instanceof UsageError) return reply(text(e.message, true)); throw e; }
          return reply(text(JSON.stringify(scan(target, { only: a.only }), null, 2)));
        }
        if (params.name === 'prove') {
          if (typeof a.config !== 'string') return reply(text('config is required', true));
          const cfgPath = inside(options.cwd ?? process.cwd(), a.config, true);
          if (!cfgPath) return reply(text('config must be a file inside the server\'s working folder', true));
          const report = await prove(loadConfig(cfgPath), { env: options.env ?? process.env, fetchImpl: options.fetchImpl });
          return reply(text(JSON.stringify(report, null, 2)));
        }
        if (params.name === 'list_rules') return reply(text(JSON.stringify(RULES.map(({ id: rid, severity, claims, detector, title }) => ({ id: rid, severity, claims, detector, title })), null, 2)));
        if (params.name === 'explain_rule') {
          const r = ruleById(String(a.id ?? '').toUpperCase());
          return r ? reply(text(JSON.stringify({ ...r, ...suggestionFor(r.id) }, null, 2))) : reply(text(`unknown rule ${a.id}`, true));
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

export function serve(input = process.stdin, output = process.stdout, { handler = handle, log = (t) => process.stderr.write(t + '\n') } = {}) {
  // One message at a time, answered in the order received; closing stdin waits for the last answer.
  const rl = createInterface({ input, terminal: false });
  let queue = Promise.resolve();
  // Whatever one message does, the server answers it and goes on to the next. Handling it and
  // writing its answer are both inside the try, so a throw in either becomes an internal error for
  // that message alone; the client gets a fixed phrase and the detail goes to stderr. The .catch on
  // each link keeps the queue resolved even if writing that error fails too, so the next message
  // still runs and closing stdin still ends the server.
  const answer = async (line) => {
    let msg;
    try { msg = JSON.parse(line); } catch { output.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n'); return; }
    const id = isObject(msg) && msg.id !== undefined && (typeof msg.id === 'string' || typeof msg.id === 'number') ? msg.id : null;
    try {
      const res = await handler(msg);
      if (res) output.write(JSON.stringify(res) + '\n');
    } catch (e) {
      log(`filelayer-review mcp: internal error on message ${JSON.stringify(id)}: ${e?.stack ?? e}`);
      output.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32603, message: 'internal error' } }) + '\n');
    }
  };
  rl.on('line', (line) => {
    if (!line.trim()) return;
    queue = queue.then(() => answer(line)).catch((e) => log(`filelayer-review mcp: could not answer a message: ${e?.stack ?? e}`));
  });
  return new Promise((r) => rl.on('close', () => queue.then(r)));
}
