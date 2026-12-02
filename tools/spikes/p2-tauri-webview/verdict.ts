import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [recorderDir, cspFile] = process.argv.slice(2) as [string, string];
const MARKER = 'p2-webview-marker-b41c9e27';
const GATEWAY_PREFIX = 'https://127.0.0.1:3443/';

function lines(name: string): Record<string, unknown>[] {
  const file = join(recorderDir, `${name}.jsonl`);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line));
}

const access = lines('access');
const errors = lines('error');
const reports = lines('report').map((entry) => {
  try {
    return JSON.parse(String(entry.body));
  } catch {
    return { unparsed: String(entry.body) };
  }
});
const received = reports.find((report) => report.marker === MARKER);
const csp = readFileSync(cspFile, 'utf8').trim();
const cspSha256 = createHash('sha256').update(csp).digest('hex');

let verdict: 'PASS' | 'FAIL' | 'BLOCKED-NEEDS-HUMAN';
let reason: string;
if (
  received !== undefined &&
  String(received.location).startsWith(GATEWAY_PREFIX)
) {
  verdict = 'PASS';
  reason = 'the webview reported the marker from the gateway origin';
} else if (received !== undefined) {
  verdict = 'FAIL';
  reason = 'marker received from an unexpected location';
} else if (reports.length > 0) {
  verdict = 'FAIL';
  reason = 'a report arrived without the expected marker';
} else if (access.length === 0) {
  verdict = 'BLOCKED-NEEDS-HUMAN';
  reason =
    'no request reached the gateway stand-in: the webview most likely does not trust the private CA yet (human step: tray Trust CA, then Quit and rerun)';
} else {
  verdict = 'FAIL';
  reason = 'requests reached the stand-in but no report arrived';
}

console.log(
  JSON.stringify(
    {
      verdict,
      reason,
      marker: MARKER,
      cspSha256,
      accessCount: access.length,
      accessPaths: access.map((entry) => `${entry.method} ${entry.path}`),
      reportCount: reports.length,
      report: received ?? reports[0] ?? null,
      standInErrors: errors,
    },
    null,
    2,
  ),
);
process.exitCode =
  verdict === 'PASS' ? 0 : verdict === 'BLOCKED-NEEDS-HUMAN' ? 2 : 1;
