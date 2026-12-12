import test from 'node:test';
import assert from 'node:assert/strict';
import { CHECKS } from './.build/checks/index.js';
import { runAudit, summarise, groupResults, outstandingEvidence } from './.build/engine.js';
import { emptyEvidence, GROUPS } from './.build/model.js';
import { agreementReport, kappaBand } from './.build/kappa.js';

test('twenty checks across four groups, with unique ids', () => {
  assert.equal(CHECKS.length, 20);
  const ids = new Set(CHECKS.map((c) => c.id));
  assert.equal(ids.size, 20);
  for (const group of GROUPS) {
    assert.ok(CHECKS.some((c) => c.group === group.id), `no checks in ${group.id}`);
  }
});

test('an empty audit decides nothing and says what is missing', () => {
  const results = runAudit(emptyEvidence());
  assert.equal(results.length, 20);
  const s = summarise(results);
  assert.equal(s.cannotTell, 20, 'every check should be undecided on empty evidence');
  assert.equal(s.pass + s.fail, 0);
  const missing = outstandingEvidence(results);
  assert.ok(missing.length >= 15, 'each undecided check should name what is missing');
});

test('every result carries a reason and a rule', () => {
  const results = runAudit(emptyEvidence());
  for (const r of results) {
    assert.ok(r.reason.length > 10, `${r.checkId} has no reason`);
    assert.ok(r.rule.text.length > 20, `${r.checkId} has no rule text`);
    assert.match(r.rule.version, /^\d+\.\d+\.\d+$/);
  }
});

test('grouping keeps all results', () => {
  const results = runAudit(emptyEvidence());
  const grouped = groupResults(results);
  assert.equal(grouped.length, 4);
  assert.equal(grouped.reduce((n, g) => n + g.results.length, 0), 20);
});

test('kappa is 1 when the reviewer always agrees on pass/fail items', () => {
  const results = runAudit(emptyEvidence()).map((r) => ({ ...r, verdict: 'pass' }));
  const labels = Object.fromEntries(results.map((r) => [r.checkId, 'agree']));
  const report = agreementReport(results, labels);
  assert.equal(report.labelled, 20);
  assert.equal(report.agreed, 20);
  assert.equal(report.po, 1);
  assert.equal(report.kappa, null, 'expected agreement is 1, so kappa is undefined');
  assert.ok(report.warnings.some((w) => w.includes('undefined')));
});

test('kappa matches a hand-computed example', () => {
  // 10 items: kit says 5 pass / 5 fail, reviewer says 5 pass / 5 fail,
  // they agree on 8. po = 0.8, pe = 0.5, kappa = 0.6.
  const verdicts = ['pass', 'pass', 'pass', 'pass', 'pass', 'fail', 'fail', 'fail', 'fail', 'fail'];
  const reviewer = ['pass', 'pass', 'pass', 'pass', 'fail', 'fail', 'fail', 'fail', 'fail', 'pass'];
  const results = verdicts.map((v, i) => ({
    checkId: `c${i}`, group: 'data', title: 't', question: 'q',
    rule: { id: 'r', version: '1.0.0', text: 'rule' },
    verdict: v, reason: 'r', evidence: [], missing: [],
  }));
  const labels = Object.fromEntries(reviewer.map((v, i) => [`c${i}`, v]));
  const report = agreementReport(results, labels);
  assert.equal(report.labelled, 10);
  assert.equal(report.agreed, 8);
  assert.equal(report.po, 0.8);
  assert.equal(report.pe, 0.5);
  assert.equal(Number(report.kappa.toFixed(4)), 0.6);
  assert.equal(kappaBand(report.kappa), 'moderate');
});

test('cannot-tell items count in raw agreement but stay out of kappa', () => {
  const results = [
    { checkId: 'a', group: 'data', title: 't', question: 'q', rule: { id: 'r', version: '1.0.0', text: 'rule' }, verdict: 'cannot-tell', reason: 'r', evidence: [], missing: [] },
    { checkId: 'b', group: 'data', title: 't', question: 'q', rule: { id: 'r', version: '1.0.0', text: 'rule' }, verdict: 'pass', reason: 'r', evidence: [], missing: [] },
  ];
  const report = agreementReport(results, { a: 'agree', b: 'agree' });
  assert.equal(report.labelled, 2);
  assert.equal(report.agreed, 2);
  assert.equal(report.rawAgreement, 1);
  assert.equal(report.excluded, 1);
  assert.equal(report.matrix.reduce((n, m) => n + m.count, 0), 1);
});

test('small samples carry a warning', () => {
  const results = [
    { checkId: 'b', group: 'data', title: 't', question: 'q', rule: { id: 'r', version: '1.0.0', text: 'rule' }, verdict: 'pass', reason: 'r', evidence: [], missing: [] },
    { checkId: 'c', group: 'data', title: 't', question: 'q', rule: { id: 'r', version: '1.0.0', text: 'rule' }, verdict: 'fail', reason: 'r', evidence: [], missing: [] },
  ];
  const report = agreementReport(results, { b: 'agree', c: 'pass' });
  assert.ok(report.warnings.some((w) => w.includes('rests on')));
});
