import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = new URL('../.github/workflows/', import.meta.url).pathname;
const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
const read = (f) => readFileSync(join(dir, f), 'utf8');
// Comments removed, so a rule that only appears in a comment does not count (N151 c).
const code = (t) => t.split('\n').filter((l) => !/^\s*#/.test(l)).map((l) => l.replace(/\s+#.*$/, '')).join('\n');
// The lines of the top-level permissions block (N151 a): an extra line after contents: read is caught.
const topPermissions = (t) => {
  const m = code(t).match(/^permissions:[^\n]*\n((?:[ \t]+[^\n]*\n?)*)/m);
  return m ? m[1].split('\n').map((l) => l.trim()).filter(Boolean) : null;
};
// Each job of a workflow, by name, as text (N159).
const jobs = (t) => {
  const c = code(t); const body = c.slice(c.search(/^jobs:\s*$/m)); const out = {};
  for (const m of body.matchAll(/^  ([A-Za-z_][\w-]*):[ \t]*\n((?:    [^\n]*\n?|[ \t]*\n)*)/gm)) out[m[1]] = m[2];
  return out;
};
// Keys at one indent, so a second permissions: or steps: further down is caught.
const keysAt = (t, indent) => [...code(t).matchAll(new RegExp(`^ {${indent}}([A-Za-z_][\\w-]*):`, 'gm'))].map((m) => m[1]);
// Each step as text, from its "- " to the next step at the same indent or less.
const steps = (t) => {
  const lines = t.split('\n'); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^(\s*)- /); if (!m) continue;
    let j = i + 1;
    while (j < lines.length && (lines[j].trim() === '' || lines[j].match(/^\s*/)[0].length > m[1].length)) j++;
    out.push(lines.slice(i, j).join('\n'));
  }
  return out;
};

// One exception, for ci.yml only: \`uses: ./\`, the Action of the commit being tested, which the
// end-to-end job of the pull request comment runs (D226). It names no other repository and no
// version, so there is nothing to pin: it is the checked-out code itself. Any other local path, and
// ./ in any other workflow or in action.yml, still has to be a pinned sha.
test('every action in every workflow (and action.yml) is pinned to a full commit sha', () => {
  for (const [name, text] of [...files.map((f) => [f, read(f)]), ['action.yml', readFileSync(new URL('../action.yml', import.meta.url), 'utf8')]]) {
    for (const m of text.matchAll(/uses:\s*([^\s#]+)/g)) {
      if (name === 'ci.yml' && m[1] === './') continue;
      assert.match(m[1], /@[0-9a-f]{40}$/, `${name}: ${m[1]}`);
    }
  }
  const local = [...code(read('ci.yml')).matchAll(/uses:\s*(\.[^\s#]*)/g)].map((m) => m[1]);
  assert.ok(local.every((u) => u === './'), `ci.yml: a local action other than ./: ${local}`);
});

test('no workflow holds an npm token or writes outside publish; id-token only in the publish job and the registry job', () => {
  for (const f of files) {
    const t = read(f);
    assert.ok(!/NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./.test(t), `${f} uses a secret`);
    assert.ok(!/pull_request_target|workflow_run/.test(t), `${f} has a privileged trigger`);
    assert.deepEqual(topPermissions(t), ['contents: read'], `${f}: top-level permissions must be exactly contents: read`);
    const checkouts = steps(t).filter((s) => /uses:\s*actions\/checkout@/.test(s));
    assert.ok(checkouts.length > 0, `${f}: no checkout step found`);
    for (const s of checkouts) assert.match(code(s), /^\s+persist-credentials: false\s*$/m, `${f}: checkout keeps the token in .git/config`);
    if (f !== 'publish.yml') assert.ok(!/npm publish/.test(t), `${f} can publish`);
    if (f !== 'publish.yml' && f !== 'mcp-registry.yml') assert.ok(!/id-token/.test(t), `${f} can mint an OIDC token`);
    for (const m of t.matchAll(/run: \|?([\s\S]*?)(?=\n\s*- |\n\S|$)/g)) assert.ok(!/\$\{\{\s*(github\.(event|head_ref)|inputs)\./.test(m[1]), `${f}: an untrusted value is interpolated into run`);
  }
});

test('publish.yml: only on vX.Y.Z tags, refuses a tag that does not name the version, a -dev version or a commit off main, verifies before publishing', () => {
  const t = read('publish.yml');
  assert.match(t, /tags: \['v\*\.\*\.\*'\]/);
  assert.ok(!/branches:|workflow_dispatch/.test(t));
  const order = ['Tag names the package version', 'npm run verify', 'npm publish --provenance'].map((s) => t.indexOf(s));
  assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], 'checks, then verify, then publish');
  const check = code(steps(t).find((s) => s.includes('Tag names the package version')) ?? '');
  assert.match(check, /\$TAG" != "v\$v"/); assert.match(check, /-dev/); assert.match(check, /merge-base --is-ancestor "\$GITHUB_SHA" origin\/main/);
});

test('no failure is swallowed: every || ends in exit 1, no continue-on-error, no set +e (N160, verify || true)', () => {
  const all = [...files.map((f) => [f, read(f)]), ['action.yml', readFileSync(new URL('../action.yml', import.meta.url), 'utf8')]];
  for (const [name, t] of all) {
    const c = code(t);
    assert.ok(!/continue-on-error/.test(c), `${name}: continue-on-error`);
    // action.yml turns errexit off around the scan to keep its exit code; its last step fails on it (N119 test).
    if (name !== 'action.yml') assert.ok(!/set \+e\b/.test(c), `${name}: set +e`);
    for (const m of c.matchAll(/\|\|(.*)$/gm)) assert.match(m[1], /^\s*\{[^}]*\bexit 1;?\s*\}\s*$/, `${name}: "||${m[1]}" does not stop the step`);
  }
  for (const f of files) for (const l of code(read(f)).split('\n')) if (/npm run verify/.test(l)) assert.match(l, /^\s*- run: npm run verify\s*$/, `${f}: verify is not run on its own: ${l.trim()}`);
  const check = code(steps(read('publish.yml')).find((s) => s.includes('Tag names the package version')));
  assert.match(check, /merge-base --is-ancestor "\$GITHUB_SHA" origin\/main \|\| \{[^}]*exit 1;?\s*\}/, 'the merge-base check does not stop the job');
  assert.match(check, /if \[ "\$TAG" != "v\$v" \]; then [^\n]*exit 1; fi/, 'the version check does not stop the job');
  assert.match(check, /\*-dev\*\) [^\n]*exit 1;;/, 'the -dev check does not stop the job');
});

// The one exception to N160, by design and by name (06 on PR 27): the Action's "Pull request
// comment" step must not fail the job when GitHub refuses the comment, as it does on a pull request
// from a fork, whose token cannot write; the lines are annotated before, so nothing is lost. Each way
// out of that step is then say "<why>"; exit 0; fi, so the log says why.
// Everywhere else an exit 0 is allowed only where a step has nothing to do, named here with how many
// it has: not by a pattern, since a pattern can be written around (06: a three-line if ! ... then
// exit 0 passed the one-line pattern this test had first).
const EXIT0 = {
  'mcp-registry.yml': { 'Wait until npm serves this version': 1, 'The registry serves this version': 1 },
  // Not a pull request; a fork, whose token cannot comment; a newer commit, whose run checks.
  'ci.yml': { "One comment of ours, with demo's findings when the pull request changes demo/": 3 },
};
test('N160 exception: exit 0 only in the Action\'s "Pull request comment" step, always after saying why, and in the named steps that have nothing to do', () => {
  const action = readFileSync(new URL('../action.yml', import.meta.url), 'utf8');
  const stepName = (st) => /^\s*- name: (.+?)\s*$/m.exec(st.split('\n')[0])?.[1] ?? null;
  const sources = [['action.yml', action], ...files.map((f) => [f, read(f)])];
  let named = 0;
  for (const [f, t] of sources) {
    for (const [i, st] of steps(t).filter((x) => /^\s*- [A-Za-z][\w-]*:/.test(x)).entries()) {
      const c = code(st); const name = stepName(st);
      // 06's NIT on a3f5b818: a step with no name is reported by its place, not as "step null".
      const at = name === null ? `${i + 1} (no name)` : JSON.stringify(name);
      const exits = [...c.matchAll(/\bexit 0\b/g)].length;
      // 06's NIT on PR 27: a bare exit leaves with the last command's status, which can be 0, so it
      // would be an uncounted exit 0. None is allowed in any step. (awk's "{ ...; exit }" is not shell:
      // it is followed by "}", not by ";" or the end of the line.)
      const bare = [...c.matchAll(/(?<![.\w$-])exit(?=[ \t]*(?:;|$))/gm)].length;
      assert.equal(bare, 0, `${f}: step ${at} has ${bare} exit without a status`);
      if (f === 'action.yml' && name === 'Pull request comment') {
        named++;
        assert.ok(exits >= 1);
        assert.equal([...c.matchAll(/; then say "[^"\n]+"; exit 0; fi\b/g)].length, exits, 'every exit 0 of the comment step is: then say "<why>"; exit 0; fi');
        assert.ok(!/\|\|/.test(c), 'the comment step uses no ||');
        continue;
      }
      // A step that holds another list item could hide an exit 0 from the count: there is none
      // today, and one fails here rather than being skipped.
      assert.ok(!st.split('\n').slice(1).some((l) => /^\s*- [A-Za-z][\w-]*:/.test(l)), `${f}: step ${at} holds another list item`);
      assert.equal(exits, EXIT0[f]?.[name] ?? 0, `${f}: step ${at} has ${exits} exit 0`);
    }
  }
  assert.equal(named, 1, 'action.yml has one step named Pull request comment');
  for (const [f, byName] of Object.entries(EXIT0)) for (const n of Object.keys(byName)) assert.ok(steps(read(f)).some((st) => /^\s*- name: (.+?)\s*$/m.exec(st.split('\n')[0])?.[1] === n), `${f}: no step named ${n}`);
});

// 06 on the end-to-end job: two pushes in a row, and the older run, if cancel-in-progress is late,
// would find no comment (the Action of a stale run writes none) and fail. Its check step reads the
// pull request's head first, as the Action does, and stops when it is no longer its own.
test('action-e2e checks the comment only when its commit is still the head of the pull request', () => {
  const st = steps(read('ci.yml')).find((x) => /- name: One comment of ours/.test(x));
  assert.ok(st, 'ci.yml has the check step');
  const c = code(st);
  assert.match(c, /^\s+HEAD: \$\{\{ github\.event\.pull_request\.head\.sha \}\}\s*$/m);
  const head = c.search(/live=\$\(gh api "repos\/\$REPO\/pulls\/\$PR" --jq \.head\.sha\)\n\s+if \[ "\$live" != "\$HEAD" \]; then echo "[^"]+"; exit 0; fi/);
  assert.ok(head > 0, 'the step reads the head of the pull request and stops when it is not its commit');
  assert.ok(head < c.indexOf('ours.txt'), 'the head is read before the comments are');
});

test('no key is given twice: top level, and inside each job', () => {
  for (const f of files) {
    const t = read(f);
    const top = keysAt(t, 0); assert.deepEqual(top, [...new Set(top)], `${f}: a top-level key appears twice`);
    for (const [name, body] of Object.entries(jobs(t))) {
      const k = [...body.matchAll(/^    ([A-Za-z_][\w-]*):/gm)].map((m) => m[1]);
      assert.deepEqual(k, [...new Set(k)], `${f}: job ${name} has a key twice`);
    }
  }
});

test('publish.yml: verify runs in a job without id-token; the publish job needs it and runs only npm publish (N159)', () => {
  const j = jobs(read('publish.yml'));
  const pub = Object.entries(j).filter(([, b]) => /npm publish/.test(b));
  const ver = Object.entries(j).filter(([, b]) => /npm run verify/.test(b));
  assert.equal(pub.length, 1, 'exactly one job publishes'); assert.equal(ver.length, 1, 'exactly one job verifies');
  const [[pubName, pubBody]] = pub; const [[verName, verBody]] = ver;
  assert.notEqual(pubName, verName, 'verify and publish are the same job');
  assert.ok(!/id-token/.test(verBody), `${verName} can mint an OIDC token`);
  assert.ok(verBody.includes('Tag names the package version'), 'the tag checks are not in the verify job');
  assert.match(pubBody, new RegExp(`^    needs: (${verName}|\\[\\s*${verName}\\s*\\])\\s*$`, 'm'), `${pubName} does not need ${verName}`);
  assert.ok(!/^    if:/m.test(pubBody), `${pubName} has an if: that could run it after a failed verify`);
  for (const [name, body] of Object.entries(j)) if (name !== pubName) assert.ok(!/id-token/.test(body), `${name} has id-token`);
  assert.ok(!/id-token/.test(code(read('publish.yml')).split(/^jobs:/m)[0]), 'id-token at the top level');
  const runs = [...pubBody.matchAll(/run: ?\|?(.*)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(runs, ['npm publish --provenance --access public'], `${pubName} runs more than npm publish`);
  const scripts = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).scripts ?? {};
  for (const s of ['prepublish', 'prepublishOnly', 'prepack', 'prepare', 'postpack', 'publish', 'postpublish']) assert.ok(!(s in scripts), `package.json script ${s} would run with id-token`);
});

test('the v0 tag the README names does not trigger a publish; v0.1.0 does', () => {
  assert.match(readFileSync(new URL('../README.md', import.meta.url), 'utf8'), /uses: filelayer\/review@v0\b/, 'the README no longer names v0: update this test');
  const glob = read('publish.yml').match(/tags: \['([^']+)'\]/)[1];
  const re = new RegExp(`^${glob.replace(/[.]/g, '\\.').replace(/\*/g, '[^/]*')}$`);
  assert.ok(!re.test('v0'), 'v0 would publish'); assert.ok(re.test('v0.1.0'));
});

// N161: publish.yml is the one workflow that can publish, so its code is fixed whole. Any change to it
// (a step's if:, another Node version, a shallow checkout that breaks merge-base, an extra step) fails
// here and has to change this copy in the same commit, where a reviewer sees both. Comments and blank
// lines do not count; the action shas count.
const EXPECTED_PUBLISH = `name: Publish
on:
  push:
    tags: ['v*.*.*']
permissions:
  contents: read
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
        with:
          node-version: 24
      - name: Tag names the package version and points at main
        env:
          TAG: \${{ github.ref_name }}
        run: |
          v="$(node -p "require('./package.json').version")"
          if [ "$TAG" != "v$v" ]; then echo "tag $TAG does not name package.json version $v"; exit 1; fi
          case "$v" in *-dev*) echo "refusing to publish a -dev version"; exit 1;; esac
          git merge-base --is-ancestor "$GITHUB_SHA" origin/main || { echo "tag is not on main"; exit 1; }
      - run: npm run verify
  publish:
    needs: verify
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
        with:
          node-version: 24
          registry-url: https://registry.npmjs.org
      - run: npm publish --provenance --access public`;
const normalised = (t) => code(t).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim()).join('\n');

test('publish.yml is exactly the reviewed copy (N161)', () => {
  assert.equal(normalised(read('publish.yml')), EXPECTED_PUBLISH);
});

test('no workflow step or job is conditional: no if: anywhere in the workflows', () => {
  for (const f of files) assert.ok(!/^\s*(- )?if:/m.test(code(read(f))), `${f}: a step or job has if:`);
});

// The MCP registry entry. mcp-registry.yml is the only other workflow with id-token: write, and it
// runs a downloaded binary with it, so it is a separate file (npm's trusted publisher names
// publish.yml, and a token from here cannot publish to npm) and its code is fixed whole like N161.
const EXPECTED_REGISTRY = `name: MCP registry
on:
  push:
    tags: ['v*.*.*']
permissions:
  contents: read
jobs:
  registry:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
        with:
          node-version: 24
      - name: Tag names the package version and points at main, server.json names it too
        env:
          TAG: \${{ github.ref_name }}
        run: |
          v="$(node -p "require('./package.json').version")"
          if [ "$TAG" != "v$v" ]; then echo "tag $TAG does not name package.json version $v"; exit 1; fi
          case "$v" in *-dev*) echo "refusing a -dev version"; exit 1;; esac
          git merge-base --is-ancestor "$GITHUB_SHA" origin/main || { echo "tag is not on main"; exit 1; }
          s="$(node -p "require('./server.json').version")"
          p="$(node -p "require('./server.json').packages[0].version")"
          m="$(node -p "require('./package.json').mcpName")"
          n="$(node -p "require('./server.json').name")"
          if [ "$s" != "$v" ]; then echo "server.json names $s, package.json $v"; exit 1; fi
          if [ "$p" != "$v" ]; then echo "server.json packages[0] names $p, package.json $v"; exit 1; fi
          if [ "$m" != "$n" ]; then echo "package.json mcpName $m is not server.json name $n"; exit 1; fi
      - name: Wait until npm serves this version
        run: |
          v="$(node -p "require('./package.json').version")"
          for i in $(seq 1 80); do
            if [ "$(npm view "@filelayer/review@$v" version --prefer-online 2>/dev/null)" = "$v" ]; then exit 0; fi
            sleep 15
          done
          echo "npm does not serve @filelayer/review@$v after 20 minutes"; exit 1
      - name: Install mcp-publisher 1.8.7, verified
        env:
          MCP_PUBLISHER_VERSION: '1.8.7'
          MCP_PUBLISHER_SHA256: '00b21004149a4ce66f0782508ae4a2bce67d1bea395a8da0bd8028159fb59579'
        run: |
          curl -fsSL -o "$RUNNER_TEMP/mcp-publisher.tar.gz" "https://github.com/modelcontextprotocol/registry/releases/download/v\${MCP_PUBLISHER_VERSION}/mcp-publisher_linux_amd64.tar.gz"
          echo "\${MCP_PUBLISHER_SHA256}  $RUNNER_TEMP/mcp-publisher.tar.gz" | sha256sum --check --strict
          tar -xzf "$RUNNER_TEMP/mcp-publisher.tar.gz" -C "$RUNNER_TEMP" mcp-publisher
      - name: Log in with this workflow's GitHub OIDC token, and publish server.json
        run: |
          "$RUNNER_TEMP/mcp-publisher" login github-oidc
          "$RUNNER_TEMP/mcp-publisher" publish
      - name: The registry serves this version
        run: |
          v="$(node -p "require('./package.json').version")"
          for i in 1 2 3 4 5 6; do
            if curl -fsS "https://registry.modelcontextprotocol.io/v0/servers?search=io.github.filelayer/review" | V="$v" node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);process.exit((j.servers??[]).some(x=>(x.server??x).name==="io.github.filelayer/review"&&(x.server??x).version===process.env.V)?0:1)})'; then exit 0; fi
            sleep 20
          done
          echo "the registry does not serve io.github.filelayer/review $v"; exit 1`;

test('mcp-registry.yml is exactly the reviewed copy, and never publishes to npm or runs the repo\'s code', () => {
  const t = read('mcp-registry.yml');
  assert.equal(normalised(t), EXPECTED_REGISTRY);
  assert.ok(!/npm (publish|run|ci|install)|npx /.test(code(t)), 'the registry job runs npm or the repository\'s code');
  const c = code(t);
  assert.ok(c.indexOf('sha256sum --check --strict') < c.indexOf('mcp-publisher" login'), 'mcp-publisher runs before its checksum is checked');
  assert.ok(c.indexOf('Wait until npm serves') < c.indexOf('mcp-publisher" publish'), 'the entry is published before npm serves the version');
});

test('server.json names the version, the package and the name package.json does (mcpName)', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const srv = JSON.parse(readFileSync(new URL('../server.json', import.meta.url), 'utf8'));
  assert.equal(pkg.mcpName, 'io.github.filelayer/review');
  assert.equal(srv.name, pkg.mcpName);
  assert.equal(srv.version, pkg.version, 'server.json version: bump it with package.json');
  assert.equal(srv.packages.length, 1);
  assert.equal(srv.packages[0].identifier, pkg.name);
  assert.equal(srv.packages[0].version, pkg.version, 'server.json packages[0].version: bump it with package.json');
  assert.deepEqual(srv.packages[0].packageArguments.map((a) => a.value), ['mcp'], 'the client starts the server with npx @filelayer/review mcp');
  assert.ok(srv.description.length <= 100, 'the registry refuses a description over 100 characters');
  assert.ok(!pkg.files.includes('server.json'), 'server.json is not part of the npm package');
});
