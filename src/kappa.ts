import { CheckResult, ReviewerLabel, Verdict } from './model.js';

export interface AgreementReport {
  labelled: number;
  agreed: number;
  rawAgreement: number | null;
  kappa: number | null;
  po: number | null;
  pe: number | null;
  matrix: { kit: Verdict; reviewer: Verdict; count: number }[];
  excluded: number;
  warnings: string[];
}

function effectiveLabel(result: CheckResult, label: ReviewerLabel): Verdict {
  return label === 'agree' ? result.verdict : label;
}

// Cohen's kappa over the items where the kit and the reviewer both made a
// pass/fail call. Cannot-tell items are counted in raw agreement but left out
// of kappa, because a "could not decide" is not a positive or negative call.
export function agreementReport(results: CheckResult[], labels: Record<string, ReviewerLabel>): AgreementReport {
  const labelledResults = results.filter((r) => labels[r.checkId]);
  const labelled = labelledResults.length;
  const agreed = labelledResults.filter((r) => effectiveLabel(r, labels[r.checkId]) === r.verdict).length;

  const pairs = labelledResults
    .map((r) => ({ kit: r.verdict, reviewer: effectiveLabel(r, labels[r.checkId]) }))
    .filter((p): p is { kit: 'pass' | 'fail'; reviewer: 'pass' | 'fail' } => p.kit !== 'cannot-tell' && p.reviewer !== 'cannot-tell');

  const matrixMap = new Map<string, number>();
  for (const p of pairs) {
    const key = `${p.kit}|${p.reviewer}`;
    matrixMap.set(key, (matrixMap.get(key) ?? 0) + 1);
  }
  const matrix = [...matrixMap.entries()].map(([key, count]) => {
    const [kit, reviewer] = key.split('|') as [Verdict, Verdict];
    return { kit, reviewer, count };
  });

  const n = pairs.length;
  const warnings: string[] = [];
  let kappa: number | null = null;
  let po: number | null = null;
  let pe: number | null = null;

  if (n === 0) {
    warnings.push('No item has both a kit verdict and a reviewer call in pass/fail, so kappa cannot be computed.');
  } else {
    const bothPass = pairs.filter((p) => p.kit === 'pass' && p.reviewer === 'pass').length;
    const bothFail = pairs.filter((p) => p.kit === 'fail' && p.reviewer === 'fail').length;
    po = (bothPass + bothFail) / n;
    const kitPass = pairs.filter((p) => p.kit === 'pass').length / n;
    const revPass = pairs.filter((p) => p.reviewer === 'pass').length / n;
    pe = kitPass * revPass + (1 - kitPass) * (1 - revPass);
    if (pe >= 1) {
      warnings.push('Both sides gave the same verdict on every item, so kappa is undefined (expected agreement is 1). Read the raw agreement instead.');
    } else {
      kappa = (po - pe) / (1 - pe);
    }
    if (n < 10) warnings.push(`Kappa here rests on ${n} item${n === 1 ? '' : 's'}. Under about 20 it swings a lot; treat it as a direction, not a score.`);
    if (pe > 0.8 && n > 0) warnings.push('Most verdicts are the same value, which pushes expected agreement up and kappa down. That is the kappa paradox, not a worse kit.');
    if (po === 1 && n < 10) warnings.push('Perfect agreement on a handful of items is weak evidence, not proof.');
  }

  const excluded = labelled - n;
  if (excluded > 0) warnings.push(`${excluded} labelled item${excluded === 1 ? '' : 's'} had a cannot-tell on one side and were left out of kappa.`);

  return {
    labelled,
    agreed,
    rawAgreement: labelled ? agreed / labelled : null,
    kappa,
    po,
    pe,
    matrix,
    excluded,
    warnings,
  };
}

// Landis and Koch bands, applied to the value rounded to two decimals so that
// 0.6000000000000001 lands in the band a reader would expect.
export function kappaBand(kappa: number | null, items?: number): string {
  if (kappa === null) return 'not computable';
  if (items !== undefined && items < 10) return 'too few items to read as a band';
  const k = Math.round(kappa * 100) / 100;
  if (k < 0) return 'worse than chance';
  if (k < 0.2) return 'slight';
  if (k <= 0.4) return 'fair';
  if (k <= 0.6) return 'moderate';
  if (k <= 0.8) return 'substantial';
  return 'almost perfect';
}
