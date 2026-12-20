// Runs scan off the main thread, so the CLI can say that a long read is still going (see cli.js).
import { parentPort, workerData } from 'node:worker_threads';
import { scan, UsageError } from './scan/index.js';

try { parentPort.postMessage({ report: scan(workerData.dir, workerData.options) }); }
catch (e) { parentPort.postMessage({ error: { usage: e instanceof UsageError, message: e.message } }); }
