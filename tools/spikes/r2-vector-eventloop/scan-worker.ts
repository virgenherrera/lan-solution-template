// V1 worker: owns its own read-only connection and runs the copied scan on request messages.
import { Database } from 'bun:sqlite';
import { parentPort, workerData } from 'node:worker_threads';
import { nearestNow, unitVector } from './scan.js';

const db = new Database((workerData as { file: string }).file, {
  readonly: true,
  strict: true,
});
parentPort!.on('message', (m: { id: number; seed: number; k: number }) => {
  parentPort!.postMessage({
    id: m.id,
    hits: nearestNow(db, unitVector(m.seed, 384), m.k),
  });
});
parentPort!.postMessage({ ready: true });
