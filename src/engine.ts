import { CheckResult, Evidence, GroupId, Verdict } from './model.js';
import { CHECKS } from './checks/index.js';

export interface Summary {
  total: number;
  pass: number;
  fail: number;
  cannotTell: number;
  coverage: number;
}

export function runAudit(ev: Evidence): CheckResult[] {
  return CHECKS.map((check) => {
    const result = check.run(ev);
    return {
      checkId: check.id,
      group: check.group,
      title: check.title,
      question: check.question,
      rule: check.rule,
      ...result,
    };
  });
}

export function summarise(results: CheckResult[]): Summary {
  const pass = results.filter((r) => r.verdict === 'pass').length;
  const fail = results.filter((r) => r.verdict === 'fail').length;
  const cannotTell = results.filter((r) => r.verdict === 'cannot-tell').length;
  const total = results.length;
  return { total, pass, fail, cannotTell, coverage: total ? (total - cannotTell) / total : 0 };
}

export function groupResults(results: CheckResult[]): { group: GroupId; results: CheckResult[] }[] {
  const order: GroupId[] = ['data', 'reach', 'behaviour', 'policy'];
  return order.map((group) => ({ group, results: results.filter((r) => r.group === group) }));
}

export function verdictLabel(v: Verdict): string {
  if (v === 'pass') return 'Pass';
  if (v === 'fail') return 'Fail';
  return 'Cannot tell';
}

export function outstandingEvidence(results: CheckResult[]): string[] {
  const items = new Set<string>();
  for (const r of results) {
    if (r.verdict !== 'cannot-tell') continue;
    for (const m of r.missing) items.add(m);
  }
  return [...items];
}
