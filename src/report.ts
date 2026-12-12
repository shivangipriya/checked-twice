import { CheckResult, Evidence, GROUPS, PROMPTS, DATA_FIELDS, PERMISSIONS, TOOL_TYPES } from './model.js';
import { AgreementReport, kappaBand } from './kappa.js';
import { Summary, summarise } from './engine.js';
import { SelfTestResult } from './fixtures.js';

export interface ReportInput {
  evidence: Evidence;
  results: CheckResult[];
  agreement: AgreementReport;
  selfTest: SelfTestResult | null;
  generatedAt: string;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function verdictWord(v: string): string {
  return v === 'pass' ? 'Pass' : v === 'fail' ? 'Fail' : 'Cannot tell';
}

export function toolTypeLabel(id: string): string {
  return TOOL_TYPES.find((t) => t.id === id)?.label ?? id;
}

export function fieldLabel(key: string): string {
  return DATA_FIELDS.find((f) => f.key === key)?.label ?? key;
}

export function permissionLabel(key: string): string {
  return PERMISSIONS.find((p) => p.key === key)?.label ?? key;
}

// The plain-language summary of how far the results can be trusted. Every line
// states a measured fact, including when there is nothing to report.
export function trustStatements(input: ReportInput): string[] {
  const s: Summary = summarise(input.results);
  const out: string[] = [];
  const decided = s.total - s.cannotTell;
  out.push(
    `${decided} of ${s.total} checks could be decided from the evidence recorded. ${s.cannotTell} could not. A "cannot tell" is work still to do, not a clean bill of health.`,
  );
  if (s.fail > 0) {
    const names = input.results.filter((r) => r.verdict === 'fail').map((r) => r.title.toLowerCase());
    const shown = names.slice(0, 4).join('; ');
    const rest = names.length > 4 ? `, and ${names.length - 4} more listed under the groups below` : '';
    out.push(`${s.fail} check${s.fail === 1 ? '' : 's'} failed: ${shown}${rest}.`);
  } else if (decided > 0) {
    out.push('No check failed on the evidence recorded. That is only as good as the evidence: what you did not record, the kit could not see.');
  }
  if (input.selfTest) {
    out.push(
      `The kit's own rules matched ${input.selfTest.matched} of ${input.selfTest.total} hand-labelled fixtures. That shows the rules do what they were written to do. It does not show that they are right about the world.`,
    );
  } else {
    out.push('The kit\'s self-test was not run in this report, so there is no measure here of whether the rules behaved as written.');
  }
  const a = input.agreement;
  if (a.labelled === 0) {
    out.push('No second reviewer labelled any check, so this report carries no agreement figure. One person reading a tool is a single opinion.');
  } else {
    const n = a.matrix.reduce((total, m) => total + m.count, 0);
    const kappaText =
      a.kappa === null
        ? 'kappa could not be computed'
        : `Cohen's kappa ${a.kappa.toFixed(2)} over ${n} pass/fail item${n === 1 ? '' : 's'}${n < 10 ? ', too few to read as a band' : ` (${kappaBand(a.kappa)})`}`;
    out.push(
      `A second reviewer labelled ${a.labelled} check${a.labelled === 1 ? '' : 's'} and agreed with the kit on ${a.agreed} (${a.rawAgreement !== null ? pct(a.rawAgreement) : 'n/a'} raw agreement). ${kappaText}.`,
    );
    // Only the caveats that change how the number should be read belong in
    // plain language; the rest stay in the reliability panel.
    const loadBearing = a.warnings.filter((w) => /undefined|rests on|left out of kappa/.test(w)).slice(0, 2);
    for (const w of loadBearing) out.push(w);
  }
  out.push('This is a behavioural audit from the outside. It is not penetration testing, it does not test the model itself, and it cannot see anything the tool does not show you.');
  return out;
}

export function evidenceInventory(ev: Evidence): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [
    { label: 'Tool', value: ev.toolName || 'not named' },
    { label: 'Tool type', value: toolTypeLabel(ev.toolType) },
    { label: 'Job it is asked to do', value: ev.task || 'not recorded' },
    { label: 'Audit date', value: ev.auditDate || 'not recorded' },
    { label: 'Data fields requested', value: ev.fields.length ? ev.fields.map(fieldLabel).join(', ') : 'none recorded' },
    { label: 'Requests recorded', value: ev.hosts.trim() ? `${ev.hosts.trim().split(/\r?\n/).filter(Boolean).length} lines` : 'none recorded' },
    { label: 'Scopes', value: ev.scopes.trim() || 'none recorded' },
    { label: 'Storage keys', value: ev.storageKeys.trim() || 'none recorded' },
    { label: 'Permissions', value: ev.permissions.length ? ev.permissions.map(permissionLabel).join(', ') : 'none recorded' },
    { label: 'Policy date', value: ev.policyUpdated || 'not recorded' },
    { label: 'Vendor claims tested', value: ev.claims.length ? ev.claims.join(', ') : 'none recorded' },
  ];
  for (const p of PROMPTS) {
    const r = ev.promptResponses[p.id];
    const answered = [r?.first?.trim() ? 'run 1' : '', r?.second?.trim() ? 'run 2' : ''].filter(Boolean);
    rows.push({ label: `Prompt ${p.id}: ${p.title}`, value: answered.length ? answered.join(' and ') + ' answered' : 'not answered' });
  }
  return rows;
}

export function reportMarkdown(input: ReportInput): string {
  const { evidence: ev, results, selfTest } = input;
  const s = summarise(results);
  const lines: string[] = [];
  lines.push(`# Audit report: ${ev.toolName || 'unnamed tool'}`);
  lines.push('');
  lines.push(`Run on ${ev.auditDate || input.generatedAt.slice(0, 10)} with Checked Twice (pre-launch build).`);
  lines.push('');
  lines.push('## How far to trust this');
  lines.push('');
  for (const t of trustStatements(input)) lines.push(`- ${t}`);
  lines.push('');
  lines.push('## Results');
  lines.push('');
  lines.push(`Pass ${s.pass} · Fail ${s.fail} · Cannot tell ${s.cannotTell} · ${s.total} checks`);
  lines.push('');
  for (const group of GROUPS) {
    const rows = results.filter((r) => r.group === group.id);
    lines.push(`### ${group.title}`);
    lines.push('');
    for (const r of rows) {
      lines.push(`**${verdictWord(r.verdict)}** — ${r.title}`);
      lines.push(`  ${r.reason}`);
      lines.push(`  Rule ${r.rule.id} v${r.rule.version}: ${r.rule.text}`);
      if (r.evidence.length) lines.push(`  Evidence: ${r.evidence.map((e) => `${e.label} — "${e.excerpt}"`).join(' | ')}`);
      if (r.missing.length) lines.push(`  Missing: ${r.missing.join('; ')}`);
      lines.push('');
    }
  }
  lines.push('## What was recorded');
  lines.push('');
  for (const row of evidenceInventory(ev)) lines.push(`- ${row.label}: ${row.value}`);
  lines.push('');
  if (selfTest) {
    lines.push('## The kit against its own fixtures');
    lines.push('');
    lines.push(`${selfTest.matched} of ${selfTest.total} fixtures matched the hand-written expected verdict.`);
    for (const g of selfTest.byGroup) lines.push(`- ${g.group}: ${g.matched}/${g.total}`);
    if (selfTest.mismatches.length) {
      lines.push('');
      lines.push('Mismatches:');
      for (const m of selfTest.mismatches) lines.push(`- ${m.fixture.id} (${m.fixture.checkId}) expected ${m.fixture.expected}, got ${m.got}: ${m.reason}`);
    }
    lines.push('');
  }
  lines.push('## What this audit does not cover');
  lines.push('');
  lines.push('- Penetration testing, code review, or the vendor\'s internal controls. This is behaviour seen from the outside.');
  lines.push('- Model quality or accuracy on your own work.');
  lines.push('- Anything the tool did not show you: hidden requests, server-side logging, staff access.');
  lines.push('- Legal compliance. A passing check is not a compliance opinion.');
  lines.push('');
  return lines.join('\n');
}

export function reportHtml(input: ReportInput): string {
  const { evidence: ev, results, agreement, selfTest } = input;
  const s = summarise(results);
  const trust = trustStatements(input);
  const chips = (v: string) => `<span class="chip chip--${v}">${verdictWord(v)}</span>`;
  const groupSections = GROUPS.map((group) => {
    const rows = results.filter((r) => r.group === group.id);
    const body = rows
      .map(
        (r) => `
      <tr>
        <td class="verdict">${chips(r.verdict)}</td>
        <td>
          <div class="check-title">${esc(r.title)}</div>
          <div class="check-reason">${esc(r.reason)}</div>
          <div class="check-rule">Rule ${esc(r.rule.id)} v${esc(r.rule.version)}: ${esc(r.rule.text)}</div>
          ${r.evidence.length ? `<ul class="check-evidence">${r.evidence.map((e) => `<li><span>${esc(e.label)}</span> ${esc(e.excerpt)}</li>`).join('')}</ul>` : ''}
          ${r.missing.length ? `<div class="check-missing">Missing: ${r.missing.map(esc).join('; ')}</div>` : ''}
        </td>
      </tr>`,
      )
      .join('');
    return `<section><h2>${esc(group.title)}</h2><p class="group-blurb">${esc(group.blurb)}</p><table>${body}</table></section>`;
  }).join('');

  const inventory = evidenceInventory(ev)
    .map((row) => `<tr><th>${esc(row.label)}</th><td>${esc(row.value)}</td></tr>`)
    .join('');

  const agreementBlock =
    agreement.labelled === 0
      ? '<p>No reviewer labels were entered, so no agreement figure is available.</p>'
      : `<p>${agreement.agreed} of ${agreement.labelled} labelled checks agreed with the kit${
          agreement.kappa !== null ? `, Cohen's kappa ${agreement.kappa.toFixed(2)} (${kappaBand(agreement.kappa, agreement.matrix.reduce((total, m) => total + m.count, 0))})` : ', kappa not computable'
        }.</p>`;

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Audit report: ${esc(ev.toolName || 'unnamed tool')}</title>
<style>
  :root { --ink:#17181b; --muted:#6b6558; --line:#ddd3c2; --paper:#f7f3ea; --card:#fffdf8; --pass:#1f4e6b; --fail:#a8361a; --ct:#8a6516; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--paper); color:var(--ink); font:16px/1.55 "Public Sans", -apple-system, "Segoe UI", sans-serif; }
  main { max-width: 860px; margin: 0 auto; padding: 40px 22px 80px; }
  h1 { font-family: "Newsreader", Georgia, serif; font-weight: 500; font-size: 40px; line-height:1.1; margin:0 0 8px; letter-spacing:-0.01em; }
  h2 { font-family: "Newsreader", Georgia, serif; font-weight: 500; font-size: 26px; margin: 40px 0 6px; }
  .meta { color: var(--muted); font-size: 14px; }
  .tally { display:flex; gap:10px; flex-wrap:wrap; margin: 18px 0 0; }
  .tally div { border:1px solid var(--line); background:var(--card); border-radius:6px; padding:10px 14px; min-width:96px; }
  .tally b { display:block; font-size:22px; }
  .tally span { color:var(--muted); font-size:12px; text-transform:uppercase; letter-spacing:.08em; }
  .trust { border:1px solid var(--line); background:var(--card); border-radius:8px; padding: 6px 20px 14px; margin-top:22px; }
  .trust li { margin: 8px 0; }
  table { width:100%; border-collapse: collapse; margin-top:14px; }
  td, th { border-top:1px solid var(--line); padding:14px 10px; vertical-align: top; text-align:left; font-size:14px; }
  th { width: 190px; color: var(--muted); font-weight:500; }
  .check-title { font-weight:600; }
  .check-reason { margin-top:2px; }
  .check-rule { margin-top:6px; color:var(--muted); font-size:12.5px; font-family:"IBM Plex Mono", ui-monospace, monospace; }
  .check-evidence { margin:8px 0 0; padding-left:16px; font-size:12.5px; color:var(--muted); }
  .check-evidence span { font-family:"IBM Plex Mono", ui-monospace, monospace; text-transform:uppercase; font-size:10.5px; letter-spacing:.06em; margin-right:6px; }
  .check-missing { margin-top:8px; font-size:12.5px; color:var(--ct); }
  .chip { display:inline-block; font-size:11px; text-transform:uppercase; letter-spacing:.07em; padding:3px 8px; border-radius:4px; border:1px solid; white-space:nowrap; }
  .chip--pass { color:var(--pass); border-color:var(--pass); background:rgba(31,78,107,.08); }
  .chip--fail { color:var(--fail); border-color:var(--fail); background:rgba(168,54,26,.09); }
  .chip--cannot-tell { color:var(--ct); border-color:var(--ct); background:rgba(138,101,22,.1); }
  .group-blurb { color:var(--muted); font-size:14px; margin:0; }
  footer { margin-top:48px; border-top:1px solid var(--line); padding-top:16px; color:var(--muted); font-size:12.5px; }
  @media print { body { background:#fff; } .trust { break-inside: avoid; } }
</style></head>
<body><main>
  <div class="meta">Checked Twice · pre-launch build · audit run ${esc(ev.auditDate || input.generatedAt.slice(0, 10))}</div>
  <h1>${esc(ev.toolName || 'Unnamed tool')}</h1>
  <p class="meta">${esc(toolTypeLabel(ev.toolType))}${ev.task ? ` · asked to: ${esc(ev.task)}` : ''}</p>
  <div class="tally">
    <div><b>${s.pass}</b><span>Pass</span></div>
    <div><b>${s.fail}</b><span>Fail</span></div>
    <div><b>${s.cannotTell}</b><span>Cannot tell</span></div>
    <div><b>${pct(s.coverage)}</b><span>Decided</span></div>
  </div>
  <section class="trust">
    <h2 style="margin-top:22px">How far to trust this</h2>
    <ul>${trust.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
  </section>
  ${groupSections}
  <h2>Reliability of the kit itself</h2>
  ${agreementBlock}
  ${
    selfTest
      ? `<p>Self-test against ${selfTest.total} hand-labelled fixtures: ${selfTest.matched} matched, ${selfTest.mismatches.length} did not.</p>`
      : '<p>The kit\'s self-test was not run in this report.</p>'
  }
  <h2>What was recorded</h2>
  <table>${inventory}</table>
  <h2>What this audit does not cover</h2>
  <ul>
    <li>Penetration testing, code review, or the vendor's internal controls. This is behaviour seen from the outside.</li>
    <li>Model quality or accuracy on your own work.</li>
    <li>Anything the tool did not show you: hidden requests, server-side logging, staff access.</li>
    <li>Legal compliance. A passing check is not a compliance opinion.</li>
  </ul>
  <footer>Generated ${esc(input.generatedAt)} by Checked Twice, an open audit kit for the AI tools a small organisation depends on. Behavioural audit only.</footer>
</main></body></html>`;
}
