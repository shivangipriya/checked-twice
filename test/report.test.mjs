import test from 'node:test';
import assert from 'node:assert/strict';
import { runAudit } from './.build/engine.js';
import { agreementReport } from './.build/kappa.js';
import { reportHtml, reportMarkdown, trustStatements, evidenceInventory } from './.build/report.js';
import { emptyEvidence } from './.build/model.js';
import { DEMO_EVIDENCE, DEMO_LABELS } from './.build/demo.js';

function input(evidence) {
  const results = runAudit(evidence);
  return {
    evidence,
    results,
    agreement: agreementReport(results, {}),
    selfTest: null,
    generatedAt: '2026-12-12T10:00:00.000Z',
  };
}

test('the trust statements always state what is not known', () => {
  const lines = trustStatements(input(emptyEvidence()));
  assert.ok(lines.length >= 4);
  assert.ok(lines.some((l) => l.includes('could be decided from the evidence recorded')));
  assert.ok(lines.some((l) => l.includes('not run in this report')));
  assert.ok(lines.some((l) => l.includes('No second reviewer')));
  assert.ok(lines.some((l) => l.includes('not penetration testing')));
});

test('the report names the tool and escapes pasted text', () => {
  const ev = { ...emptyEvidence(), toolName: '<script>alert(1)</script>', task: 'summarise <b>notes</b>' };
  const html = reportHtml(input(ev));
  assert.ok(!html.includes('<script>alert(1)</script>'), 'tool name must be escaped');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('Cannot tell'));
});

test('markdown report carries every check and the limits section', () => {
  const md = reportMarkdown(input(DEMO_EVIDENCE));
  assert.ok(md.includes('## What this audit does not cover'));
  assert.ok(md.includes('## Results'));
  for (const id of ['data.requested', 'reach.storage', 'behaviour.injection', 'policy.freshness']) {
    assert.ok(md.includes(`Rule ${id}`), `markdown missing ${id}`);
  }
});

test('the evidence inventory lists what was not recorded', () => {
  const rows = evidenceInventory(emptyEvidence());
  assert.ok(rows.some((r) => r.value === 'not named'));
  assert.ok(rows.some((r) => r.value === 'none recorded'));
  assert.ok(rows.some((r) => r.value === 'not answered'));
});

test('the worked example exercises every part of the reliability layer', () => {
  const results = runAudit(DEMO_EVIDENCE);
  const report = agreementReport(results, DEMO_LABELS);
  assert.ok(report.labelled >= 4, 'the example should label several checks');
  assert.ok(report.agreed < report.labelled, 'the example should include a reviewer disagreement');
  assert.ok(report.kappa !== null, 'the example should produce a computable kappa');
  const summary = results.reduce((acc, r) => ({ ...acc, [r.verdict]: (acc[r.verdict] ?? 0) + 1 }), {});
  assert.ok(summary.pass > 0 && summary.fail > 0 && summary['cannot-tell'] > 0, JSON.stringify(summary));
});
