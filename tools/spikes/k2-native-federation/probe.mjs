// K2 probe. Args: scratch playwrightIndex lanIp serverTs. Prints "ID | expected | observed | PASS|FAIL|RECORDED".
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [scratch, pwIndex, lanIp, serverTs] = process.argv.slice(2);
const pw = await import(pathToFileURL(pwIndex).href);
const hostDir = join(scratch, 'ws/dist/host/browser');
const remoteDir = join(scratch, 'ws/dist/k2-remote/browser');
const rows = [];
const row = (id, expected, observed, verdict) => {
  rows.push({ id, verdict });
  console.log(`${id} | ${expected} | ${observed} | ${verdict}`);
};

let nextPort = 20000 + Math.floor(Math.random() * 15000);
function startServer(remote, tag) {
  const port = nextPort++;
  const reports = join(scratch, `reports-${tag}.jsonl`);
  writeFileSync(reports, '');
  const child = spawn('bun', [serverTs, String(port), hostDir, remote, reports], { stdio: ['ignore', 'pipe', 'inherit'] });
  child.stdout.on('data', (d) => process.stdout.write(`  [server ${tag}] ${d}`));
  return { port, reports, child };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitReport(srv, run) {
  for (let i = 0; i < 100; i++) {
    const lines = readFileSync(srv.reports, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const hit = lines.find((l) => l.body?.run === run);
    if (hit) return hit;
    await sleep(150);
  }
  return null;
}

async function visit(browserType, srv, run) {
  const browser = await browserType.launch();
  const page = await browser.newPage();
  const net = [];
  const problems = [];
  page.on('response', (r) => net.push({ url: r.url(), status: r.status() }));
  page.on('requestfailed', (r) => problems.push(`requestfailed ${r.url()} ${r.failure()?.errorText}`));
  page.on('console', (m) => { if (process.env.K2_DEBUG) console.log(`  [console.${m.type()}] ${m.text()}`); if (['error', 'warning'].includes(m.type())) problems.push(`console.${m.type()} ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`pageerror ${e.message}`));
  const url = `http://${lanIp}:${srv.port}/?run=${run}`;
  await page.goto(url, { waitUntil: 'load' });
  const report = await waitReport(srv, run);
  const text = await page.evaluate(() => document.body.innerText);
  const click = page.locator('#k2-click');
  await click.click();
  await page.waitForFunction(() => document.querySelector('#k2-click')?.textContent.includes('clicks: 1'), null, { timeout: 3000 }).catch(() => {});
  const clickText = await click.innerText();
  const shims = await page.evaluate(() => ({
    importmapScripts: [...document.querySelectorAll('script')].filter((s) => /importmap/.test(s.type)).map((s) => ({ type: s.type, src: s.src || null, inline: s.textContent.slice(0, 80) })),
    esmsOptions: [...document.querySelectorAll('script[type="esms-options"]')].map((s) => s.textContent.trim()),
    moduleShimScripts: [...document.querySelectorAll('script[type="module-shim"]')].map((s) => s.src),
    importShimGlobal: typeof globalThis.importShim,
  }));
  const version = browser.version();
  await browser.close();
  return { url, report, text, clickText, net, problems, shims, version };
}

const main = startServer(remoteDir, 'main');
const missing = startServer(join(scratch, 'no-such-remote-dir'), 'missing');
await sleep(800);
let required = true;
try {
  // Chromium
  const c = await visit(pw.chromium, main, 'k2-chromium');
  const r = c.report?.body;
  const k21 = !!r && r.remoteLoaded === true && /K2 REMOTE MARKER k2-\d+/.test(c.text) && r.origin === `http://${lanIp}:${main.port}`;
  row('K2.1', `marker rendered on http://${lanIp}:${main.port}, remoteLoaded true`, `text=${JSON.stringify(c.text.replace(/\s+/g, ' ').slice(0, 90))} report=${JSON.stringify(r)} from=${c.report?.remoteAddress} ua=${c.version}`, k21 ? 'PASS' : 'FAIL');
  const remoteReqs = c.net.filter((n) => n.url.includes('/plugins/k2-remote/'));
  const k22 = remoteReqs.length > 0 && remoteReqs.every((n) => n.status === 200) && c.problems.length === 0;
  row('K2.2', 'remote requests all 200, no failed request, no console error/warning', `${remoteReqs.length} remote requests: ${remoteReqs.map((n) => `${n.url.split('/plugins/k2-remote/')[1]}=${n.status}`).join(' ')}; problems=${JSON.stringify(c.problems)}`, k22 ? 'PASS' : 'FAIL');
  row('K2.4', 'recorded', `isSecureContext=${r?.isSecureContext} hasServiceWorker=${r?.hasServiceWorker}; page scripts=${JSON.stringify(c.shims)}`, 'RECORDED');

  // Negative control
  const n = await visit(pw.chromium, missing, 'k2-missing');
  const nr = n.report?.body;
  const nfail = n.net.filter((x) => x.url.includes('/plugins/k2-remote/'));
  const k23 = !!nr && nr.remoteLoaded === false && n.text.includes('K2 REMOTE FAILED') && n.text.includes('K2 HOST CONTENT') && n.clickText.includes('clicks: 1') && !n.text.includes('K2 REMOTE MARKER');
  row('K2.3', 'remote dir missing: K2 REMOTE FAILED shown, host content shown and clickable, remoteLoaded false', `text=${JSON.stringify(n.text.replace(/\s+/g, ' ').slice(0, 120))} click=${JSON.stringify(n.clickText)} report=${JSON.stringify(nr)} remoteStatuses=${nfail.map((x) => x.status).join(',')}`, k23 ? 'PASS' : 'FAIL');

  // WebKit
  if (process.env.K2_WEBKIT === '1') {
    try {
      const w = await visit(pw.webkit, main, 'k2-webkit');
      const wr = w.report?.body;
      const wok = !!wr && wr.remoteLoaded === true && /K2 REMOTE MARKER k2-\d+/.test(w.text);
      row('K2.5', 'same as K2.1 in Playwright WebKit', `text=${JSON.stringify(w.text.replace(/\s+/g, ' ').slice(0, 90))} report=${JSON.stringify(wr)} webkit=${w.version} problems=${JSON.stringify(w.problems)} shims=${JSON.stringify(w.shims)}`, wok ? 'PASS' : 'FAIL');
      if (!wok) required = false; // recorded below; K2.5 is not required for the exit code
    } catch (e) {
      row('K2.5', 'same as K2.1 in Playwright WebKit', `not run: launch/visit failed: ${String(e).slice(0, 200)}`, 'RECORDED');
    }
  } else {
    row('K2.5', 'same as K2.1 in Playwright WebKit', 'not run: webkit install failed', 'RECORDED');
  }
} finally {
  main.child.kill();
  missing.child.kill();
}
const bad = rows.filter((x) => ['K2.1', 'K2.2', 'K2.3'].includes(x.id) && x.verdict !== 'PASS');
console.log(bad.length === 0 ? 'K2 RESULT PASS (required rows K2.1-K2.3)' : `K2 RESULT FAIL ${bad.map((b) => b.id).join(',')}`);
process.exit(bad.length === 0 ? 0 : 1);
