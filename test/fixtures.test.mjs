import test from 'node:test';
import assert from 'node:assert/strict';
import { FIXTURES, runSelfTest } from './.build/fixtures.js';
import { CHECKS } from './.build/checks/index.js';

test('every check has at least two fixtures', () => {
  const counts = new Map();
  for (const f of FIXTURES) counts.set(f.checkId, (counts.get(f.checkId) ?? 0) + 1);
  for (const check of CHECKS) {
    assert.ok((counts.get(check.id) ?? 0) >= 2, `${check.id} has ${counts.get(check.id) ?? 0} fixtures`);
  }
});

test('fixture ids are unique and reference real checks', () => {
  const ids = new Set();
  const checkIds = new Set(CHECKS.map((c) => c.id));
  for (const f of FIXTURES) {
    assert.ok(!ids.has(f.id), `duplicate fixture id ${f.id}`);
    ids.add(f.id);
    assert.ok(checkIds.has(f.checkId), `unknown check ${f.checkId}`);
  }
});

test('every fixture gives the verdict it was written to give', () => {
  const result = runSelfTest();
  const detail = result.mismatches
    .map((m) => `${m.fixture.id} (${m.fixture.checkId}) expected ${m.fixture.expected}, got ${m.got}: ${m.reason}`)
    .join('\n');
  assert.equal(result.mismatches.length, 0, `\n${detail}`);
  assert.equal(result.matched, result.total);
});

test('the fixture set covers all three verdicts', () => {
  const seen = new Set(FIXTURES.map((f) => f.expected));
  assert.deepEqual([...seen].sort(), ['cannot-tell', 'fail', 'pass']);
});
