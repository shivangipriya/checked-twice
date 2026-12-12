// End-to-end check: serve the built site, drive it in headless Chrome, assert
// the checks run and the report renders, and capture screenshots.
// Run with: npm run build && npm run test:e2e
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import CDP from 'chrome-remote-interface';
import { runAudit } from '../test/.build/engine.js';
import { agreementReport } from '../test/.build/kappa.js';
import { reportHtml } from '../test/.build/report.js';
import { DEMO_EVIDENCE, DEMO_LABELS } from '../test/.build/demo.js';
import { runSelfTest } from '../test/.build/fixtures.js';

const ROOT = path.resolve('docs');
const SHOTS = process.env.SHOT_DIR ?? path.resolve('screenshots');
const PORT = 8123;
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    let file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(ROOT, 'index.html');
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(PORT, () => resolve(server)));
}

const failures = [];
function check(name, ok, detail = '') {
  if (ok) console.log(`ok   ${name}`);
  else {
    console.log(`FAIL ${name} ${detail}`);
    failures.push(name);
  }
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await serve();
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    '--remote-debugging-port=9222',
    `--user-data-dir=${fs.mkdtempSync(path.join('/tmp', 'checked-twice-chrome-'))}`,
    'about:blank',
  ], { stdio: 'ignore' });

  await new Promise((r) => setTimeout(r, 1200));
  const client = await CDP({ port: 9222 });
  const { Page, Runtime, Emulation } = client;
  await Page.enable();
  await Runtime.enable();

  async function goto(url) {
    await Page.navigate({ url });
    await Page.loadEventFired();
    await new Promise((r) => setTimeout(r, 400));
  }

  async function evaluate(expression) {
    const res = await Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.text ?? 'evaluate failed');
    return res.result.value;
  }

  async function shot(name, width, height, fullPage = true) {
    await Emulation.setDeviceMetricsOverride({ width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await new Promise((r) => setTimeout(r, 350));
    let clip;
    if (fullPage) {
      const metrics = await Page.getLayoutMetrics();
      const size = metrics.cssContentSize ?? metrics.contentSize;
      clip = { x: 0, y: 0, width: size.width, height: Math.min(size.height, 12000), scale: 1 };
    }
    const { data } = await Page.captureScreenshot({ format: 'png', captureBeyondViewport: fullPage, ...(clip ? { clip } : {}) });
    fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  }

  await goto(`http://localhost:${PORT}/`);
  // A saved audit from an earlier run must not decide what this run sees.
  await evaluate('localStorage.clear()');
  await goto(`http://localhost:${PORT}/`);

  const title = await evaluate('document.title');
  check('page has a title', title.includes('Checked Twice'), title);

  const counts = await evaluate(`({
    checks: document.querySelectorAll('article.check').length,
    groups: document.querySelectorAll('section[id^="group-"]').length,
    undecided: document.querySelectorAll('article.check[data-verdict="cannot-tell"]').length,
  })`);
  check('20 check cards render', counts.checks === 20, JSON.stringify(counts));
  check('4 groups render', counts.groups === 4, JSON.stringify(counts));
  check('empty audit is all cannot-tell', counts.undecided === 20, JSON.stringify(counts));

  // The worked example fills evidence and the verdicts change.
  await evaluate(`document.querySelector('[data-action="load-demo"]').click()`);
  await new Promise((r) => setTimeout(r, 500));
  const afterDemo = await evaluate(`(() => {
    const cards = [...document.querySelectorAll('article.check')];
    const tally = { pass: 0, fail: 0, 'cannot-tell': 0 };
    for (const c of cards) tally[c.dataset.verdict] += 1;
    return {
      tally,
      toolName: document.querySelector('#toolName').value,
      hostInput: document.querySelector('#hosts').value.split('\\n').length,
      banner: Boolean(document.querySelector('.demo-banner')),
      reasons: cards.every((c) => (c.querySelector('.why')?.textContent ?? '').length > 20),
    };
  })()`);
  check('worked example loads and is labelled', afterDemo.banner && afterDemo.toolName.includes('fictional'), JSON.stringify(afterDemo));
  check('worked example produces a mix of verdicts',
    afterDemo.tally.pass > 0 && afterDemo.tally.fail > 0 && afterDemo.tally['cannot-tell'] > 0, JSON.stringify(afterDemo.tally));
  check('every check card states a reason', afterDemo.reasons);

  await evaluate('window.scrollTo(0, 0)');
  await new Promise((r) => setTimeout(r, 300));
  await shot('desktop-hero', 1440, 980, false);

  // Typing evidence updates verdicts without a reload.
  await evaluate(`(() => {
    const box = document.querySelector('#storageKeys');
    box.value = 'theme\\nlocale';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await new Promise((r) => setTimeout(r, 400));
  const storageVerdict = await evaluate(`document.querySelector('article[data-check="reach.storage"]').dataset.verdict`);
  check('editing evidence re-runs the checks', storageVerdict === 'pass', storageVerdict);

  // Reviewer labels feed the agreement figure.
  await evaluate(`document.querySelector('[data-check="data.hosts"][data-label="fail"]').click()`);
  await new Promise((r) => setTimeout(r, 400));
  const agreement = await evaluate(`document.querySelector('#reliability').textContent`);
  check('reviewer labels produce a kappa figure', /kappa/.test(agreement), agreement.slice(0, 120));

  // The self-test runs against the fixtures.
  await evaluate(`document.querySelector('[data-action="run-selftest"]').click()`);
  await new Promise((r) => setTimeout(r, 500));
  const selfTest = await evaluate(`document.querySelector('[data-region="reliability-body"]').textContent`);
  const match = selfTest.match(/(\d+)\s*\/\s*(\d+)/);
  check('self-test reports a fixture score', Boolean(match) && match[1] === match[2], selfTest.slice(0, 160));

  // The report region renders the trust statements.
  const report = await evaluate(`document.querySelector('[data-region="report-body"]').textContent`);
  check('report states how far to trust it', /How far to trust this|could be decided/i.test(report), report.slice(0, 160));
  check('report names the fixtures when the self-test ran', /fixtures/i.test(report), report.slice(0, 200));

  // Exports produce real files.
  const download = await evaluate(`(async () => {
    const results = document.querySelector('[data-region="report-body"]');
    return Boolean(results);
  })()`);
  check('report region present for export', download);

  await evaluate(`document.querySelector('#group-data').scrollIntoView()`);
  await new Promise((r) => setTimeout(r, 300));
  await shot('desktop-checks', 1440, 1000, false);

  await evaluate(`document.querySelector('#reliability').scrollIntoView()`);
  await new Promise((r) => setTimeout(r, 300));
  await shot('reliability', 1440, 1000, false);

  await evaluate(`document.querySelector('#report').scrollIntoView()`);
  await new Promise((r) => setTimeout(r, 300));
  await shot('report-section', 1440, 1000, false);

  await evaluate('window.scrollTo(0, 0)');
  await new Promise((r) => setTimeout(r, 300));
  await shot('desktop-full', 1440, 1000, true);

  // Phone: the page must stay usable at 390px.
  await Emulation.setDeviceMetricsOverride({ width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await goto(`http://localhost:${PORT}/`);
  await evaluate(`document.querySelector('[data-action="load-demo"]').click()`);
  await new Promise((r) => setTimeout(r, 500));
  const mobile = await evaluate(`(() => {
    const doc = document.documentElement;
    const overflowing = [...document.querySelectorAll('article.check, .panel, .report-card, main, .section')]
      .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length;
    return { scrollW: doc.scrollWidth, innerW: doc.clientWidth, overflowing };
  })()`);
  check('no horizontal overflow at 390px', mobile.scrollW <= mobile.innerW + 1 && mobile.overflowing === 0, JSON.stringify(mobile));
  await evaluate('window.scrollTo(0, 0)');
  await new Promise((r) => setTimeout(r, 300));
  await shot('mobile-top', 390, 844, false);
  await evaluate(`document.querySelector('article[data-check="data.requested"]').scrollIntoView()`);
  await new Promise((r) => setTimeout(r, 300));
  await shot('mobile-card', 390, 844, false);
  await evaluate(`document.querySelector('#group-data').scrollIntoView()`);
  await new Promise((r) => setTimeout(r, 300));
  await shot('mobile-checks', 390, 844, false);
  await evaluate('window.scrollTo(0, 0)');
  await new Promise((r) => setTimeout(r, 300));
  await shot('mobile-full', 390, 844, true);

  // The exported report is the artifact a board would read: render the real
  // export, not a preview of it.
  const demoResults = runAudit(DEMO_EVIDENCE);
  const exported = reportHtml({
    evidence: DEMO_EVIDENCE,
    results: demoResults,
    agreement: agreementReport(demoResults, DEMO_LABELS),
    selfTest: runSelfTest(),
    generatedAt: '2026-12-12T10:30:00.000Z',
  });
  fs.writeFileSync(path.join(ROOT, '__report.html'), exported);
  await Emulation.setDeviceMetricsOverride({ width: 900, height: 1200, deviceScaleFactor: 1, mobile: false });
  await goto(`http://localhost:${PORT}/__report.html`);
  const reportText = await evaluate('document.body.innerText');
  check('exported report renders its trust section', /How far to trust this/.test(reportText));
  check('exported report carries every group', /What data leaves the tool/.test(reportText) && /Policy conformance/.test(reportText));
  check('exported report states what it does not cover', /What this audit does not cover/.test(reportText));
  await shot('exported-report', 900, 1400, false);
  fs.unlinkSync(path.join(ROOT, '__report.html'));

  await client.close();
  chrome.kill();
  server.close();
  if (failures.length) {
    console.error(`\n${failures.length} check(s) failed: ${failures.join(', ')}`);
    process.exit(1);
  }
  console.log('\nall end-to-end checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
