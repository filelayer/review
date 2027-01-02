#!/usr/bin/env node
// Run by action.yml, never by the CLI: decides the pull request comment from files only. It opens
// no connection (check:no-network): the GitHub API calls are made by action.yml with gh, which
// passes in what it fetched and acts on what this prints.
//
//   node src/action/pr-comment.js <report.json> <changed.txt> <comments.json> <head sha> <scanned path> <body out> <annotations out>
//
// report.json: scan --format json. changed.txt: one changed file per line, from the repository's
// root. comments.json: the pull request's comments, one JSON object per line (gh api --paginate
// --jq '.[]'), or one JSON array. Prints one line of JSON: { action, id, remove, findings }.
import { readFileSync, writeFileSync } from 'node:fs';
import { inChangedFiles, commentBody, plan, annotations } from '../pr-comment.js';

const [reportPath, changedPath, commentsPath, head, scanned, bodyOut, annotationsOut] = process.argv.slice(2);
if (!annotationsOut) { console.error('usage: pr-comment.js <report.json> <changed.txt> <comments.json> <head sha> <scanned path> <body out> <annotations out>'); process.exit(2); }
const report = JSON.parse(readFileSync(reportPath, 'utf8'));
const changed = readFileSync(changedPath, 'utf8').split('\n');
// gh api --paginate --jq '.[]' prints one comment per line; a JSON array is read too. Only text that
// starts with [ is an array: one comment is one line, and read whole it would be one object, not a
// list (PR 29's action-e2e: the cleanup was skipped and the next push could not edit the comment).
const text = readFileSync(commentsPath, 'utf8').trim();
const comments = text === '' ? [] : text.startsWith('[') ? JSON.parse(text) : text.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
if (!Array.isArray(comments)) { console.error('pr-comment.js: comments.json is not a list of comments'); process.exit(2); }
const findings = inChangedFiles(report.findings ?? [], changed, scanned);
const body = commentBody(findings, { head, scanned });
writeFileSync(bodyOut, body);
const lines = annotations(findings, scanned);
writeFileSync(annotationsOut, lines.length ? `${lines.join('\n')}\n` : '');
process.stdout.write(JSON.stringify({ ...plan(comments, body, findings.length > 0), findings: findings.length }) + '\n');
