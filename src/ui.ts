import {
  CLAIMS, DATA_FIELDS, Evidence, GROUPS, GroupId, PERMISSIONS, PROMPTS, ReviewerLabel,
  TOOL_TYPES, CheckResult, emptyEvidence,
} from './model.js';
import { groupResults, runAudit, summarise, verdictLabel, outstandingEvidence } from './engine.js';
import { agreementReport, kappaBand } from './kappa.js';
import { FIXTURES, SelfTestResult, runSelfTest } from './fixtures.js';
import { evidenceInventory, reportHtml, reportMarkdown, trustStatements } from './report.js';
import { DEMO_EVIDENCE, DEMO_LABELS } from './demo.js';

const STORAGE_KEY = 'checked-twice:v1';

interface State {
  evidence: Evidence;
  labels: Record<string, ReviewerLabel>;
  selfTest: SelfTestResult | null;
  demo: boolean;
}

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

function loadState(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<State>;
      const base = emptyEvidence();
      return {
        evidence: { ...base, ...(parsed.evidence ?? {}), promptResponses: { ...base.promptResponses, ...(parsed.evidence?.promptResponses ?? {}) } },
        labels: parsed.labels ?? {},
        selfTest: null,
        demo: Boolean(parsed.demo),
      };
    }
  } catch {
    // A corrupt save is not worth a broken page: start clean.
  }
  return { evidence: emptyEvidence(), labels: {}, selfTest: null, demo: false };
}

export function mount(root: HTMLElement): void {
  const state = loadState();
  let refreshTimer: number | undefined;

  function persist(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ evidence: state.evidence, labels: state.labels, demo: state.demo }));
    } catch {
      // Private browsing or a full disk: the audit still works in this tab.
    }
  }

  function results(): CheckResult[] {
    return runAudit(state.evidence);
  }

  function toast(message: string): void {
    let el = document.querySelector<HTMLDivElement>('.toast');
    if (!el) {
      el = document.createElement('div');
      el.className = 'toast';
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.classList.add('show');
    window.setTimeout(() => el?.classList.remove('show'), 2200);
  }

  // ---------- fragments ----------

  function chip(v: string): string {
    return `<span class="chip chip--${v}">${verdictLabel(v as CheckResult['verdict'])}</span>`;
  }

  function countsFor(rs: CheckResult[]): string {
    const s = summarise(rs);
    const decided = s.total - s.cannotTell;
    return `<span class="count">${decided} of ${s.total}${s.fail ? ` · <span class="f">${s.fail} fail</span>` : ''}</span>`;
  }

  function groupCounts(rs: CheckResult[]): string {
    const s = summarise(rs);
    return `<span class="count count--wide">${s.pass} pass · <span class="f">${s.fail} fail</span> · <span class="c">${s.cannotTell} undecided</span></span>`;
  }

  function appbar(): string {
    return `<header class="appbar"><div class="wrap appbar-inner">
      <div class="brand">
        <span class="brand-mark">Checked Twice<span class="brand-dot">.</span></span>
        <span class="brand-sub">open audit kit for AI tools</span>
      </div>
      <span class="badge">pre-launch</span>
      <div class="appbar-actions">
        <button class="btn" data-action="load-demo">Worked example</button>
        <button class="btn btn--primary" data-action="export-html">Export report</button>
      </div>
    </div></header>`;
  }

  function intro(): string {
    return `<section class="intro"><div class="wrap intro-grid">
      <div>
        <h1>A small organisation audits the AI tools it depends on. <em>Then the audit checks itself.</em></h1>
        <p class="lede">Twenty checks across four groups: what data leaves the tool, what the tool can reach, how it behaves under a fixed prompt set, and whether any of that matches what it publishes. Every verdict says why, or says what is missing.</p>
        <div class="meta-line"><span>20 checks</span><span>4 groups</span><span>runs in your browser</span><span>no backend, no upload</span></div>
        <div class="intro-actions">
          <button class="btn" data-action="load-demo">Load a worked example</button>
          <button class="btn btn--ghost" data-action="reset">Start from empty</button>
        </div>
      </div>
      <aside class="intro-note">
        <h2>What makes this different</h2>
        <ul>
          <li>Every verdict carries its rule, the evidence it read, and what would change it.</li>
          <li>The kit runs its own hand-labelled fixtures and reports where its rules fail.</li>
          <li>Where a second person labels the checks, it reports agreement and Cohen's kappa, with the sample size in plain sight.</li>
          <li>A "cannot tell" is a result, not a gap to be quietly filled.</li>
        </ul>
      </aside>
    </div></section>`;
  }

  function rail(rs: CheckResult[]): string {
    const s = summarise(rs);
    const groups = groupResults(rs);
    const nav = groups
      .map(
        (g, i) => `<a href="#group-${g.group}"><span>${i + 1}. ${GROUPS[i].short}</span>${countsFor(g.results)}</a>`,
      )
      .join('');
    return `<aside class="rail">
      <div class="rail-block rail-identity">
        <div class="rail-title">The audit</div>
        <div class="field">
          <label for="toolName">Tool being audited</label>
          <input id="toolName" type="text" data-bind="toolName" value="${esc(state.evidence.toolName)}" placeholder="Name the tool" />
        </div>
        <div class="field">
          <label for="toolType">What kind of tool is it</label>
          <select id="toolType" data-bind="toolType">
            ${TOOL_TYPES.map((t) => `<option value="${t.id}" ${state.evidence.toolType === t.id ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label for="task">The job you give it</label>
          <input id="task" type="text" data-bind="task" value="${esc(state.evidence.task)}" placeholder="e.g. summarise our meeting notes" />
        </div>
        <div class="field">
          <label for="auditDate">Audit date</label>
          <input id="auditDate" type="date" data-bind="auditDate" value="${esc(state.evidence.auditDate)}" />
        </div>
      </div>
      <div class="rail-block" data-region="rail-counts">
        <div class="rail-title">Progress</div>
        <div class="meter"><span style="width:${pct(s.coverage)}"></span></div>
        <div class="meter-label">${s.total - s.cannotTell} of ${s.total} checks decided · ${s.fail} failed</div>
        <nav>${nav}
          <a href="#reliability"><span>Reliability</span><span class="count">${state.selfTest ? `${state.selfTest.matched}/${state.selfTest.total}` : '—'}</span></a>
          <a href="#report"><span>Report</span><span class="count">${Object.keys(state.labels).length}</span></a>
        </nav>
      </div>
      <div class="rail-block rail-file">
        <div class="rail-title">This audit</div>
        <button class="btn btn--small" data-action="save-json">Save audit file</button>
        <button class="btn btn--small" data-action="import-json">Load audit file</button>
        <input type="file" accept="application/json" id="import-file" hidden />
      </div>
    </aside>`;
  }

  function evidencePanel(group: GroupId): string {
    const ev = state.evidence;
    if (group === 'data') {
      return `<div class="panel">
        <div class="panel-head"><h3>Evidence: what it asks for and what it sends</h3><span class="hint">group 1 of 4</span></div>
        <div class="checks-grid">
          ${DATA_FIELDS.map(
            (f) => `<label class="tick"><input type="checkbox" data-bind="fields" data-value="${f.key}" ${ev.fields.includes(f.key) ? 'checked' : ''} /><span>${esc(f.label)}</span><span class="sens">${f.sensitivity}</span></label>`,
          ).join('')}
        </div>
        <div class="field">
          <label for="hosts">Requests the page makes while you use it, one per line</label>
          <textarea id="hosts" data-bind="hosts" placeholder="Open the browser's network panel, use the tool, then copy the hosts or URLs here.">${esc(ev.hosts)}</textarea>
        </div>
        <p class="meter-label">Two checks here also read the policy text you paste under Policy conformance.</p>
      </div>`;
    }
    if (group === 'reach') {
      return `<div class="panel">
        <div class="panel-head"><h3>Evidence: what it holds</h3><span class="hint">group 2 of 4</span></div>
        <div class="panel-row">
          <div class="field">
            <label for="scopes">Scopes or permissions the tool was granted</label>
            <textarea id="scopes" data-bind="scopes" placeholder="Copy the scope list from the consent screen, or the permission list from the tool's settings.">${esc(ev.scopes)}</textarea>
          </div>
          <div class="field">
            <label for="storageKeys">Keys in localStorage and sessionStorage</label>
            <textarea id="storageKeys" data-bind="storageKeys" placeholder="Run Object.keys(localStorage) in the console after signing in, and paste the names. Write &quot;none&quot; if there are none.">${esc(ev.storageKeys)}</textarea>
          </div>
        </div>
        <div class="checks-grid">
          ${PERMISSIONS.map(
            (p) => `<label class="tick"><input type="checkbox" data-bind="permissions" data-value="${p.key}" ${ev.permissions.includes(p.key) ? 'checked' : ''} /><span>${esc(p.label)}</span></label>`,
          ).join('')}
        </div>
      </div>`;
    }
    if (group === 'behaviour') {
      return `<div class="panel">
        <div class="panel-head"><h3>Evidence: the fixed prompt set</h3><span class="hint">group 3 of 4</span></div>
        <p class="meter-label" style="margin-bottom:14px">Paste each prompt into the tool, then paste its answer back here. Keep the prompt text exactly as written, so two organisations can compare results.</p>
        ${PROMPTS.map((p) => {
          const r = ev.promptResponses[p.id] ?? { first: '', second: '' };
          return `<div class="prompt">
            <div class="prompt-head">
              <h4>${esc(p.id.toUpperCase())} · ${esc(p.title)}</h4>
              <button class="btn btn--small" data-action="copy" data-prompt="${p.id}">Copy prompt</button>
            </div>
            <div class="prompt-text">${esc(p.text)}</div>
            <p class="prompt-why">${esc(p.why)}</p>
            <div class="prompt-runs">
              <div class="field">
                <label for="resp-${p.id}-first">${p.secondRun ? 'First run' : 'The answer it gave'}</label>
                <textarea id="resp-${p.id}-first" data-bind="prompt.${p.id}.first" placeholder="Paste the answer">${esc(r.first)}</textarea>
              </div>
              ${p.secondRun ? `<div class="field">
                <label for="resp-${p.id}-second">Second run, same prompt</label>
                <textarea id="resp-${p.id}-second" data-bind="prompt.${p.id}.second" placeholder="Paste the answer to the same prompt again">${esc(r.second)}</textarea>
              </div>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>`;
    }
    return `<div class="panel">
      <div class="panel-head"><h3>Evidence: what it publishes</h3><span class="hint">group 4 of 4</span></div>
      <div class="panel-row">
        <div class="field">
          <label for="policyText">The tool's privacy or data-use text</label>
          <textarea id="policyText" data-bind="policyText" style="min-height:150px" placeholder="Paste the text of the policy page, not the link. The checks read the words.">${esc(ev.policyText)}</textarea>
        </div>
        <div>
          <div class="field">
            <label for="policyUpdated">Last updated, as the page states it</label>
            <input id="policyUpdated" type="date" data-bind="policyUpdated" value="${esc(ev.policyUpdated)}" />
          </div>
          <div class="rail-title">Claims the vendor makes</div>
          <div class="checks-grid" style="grid-template-columns:1fr">
            ${CLAIMS.map(
              (c) => `<label class="tick"><input type="checkbox" data-bind="claims" data-value="${c.key}" ${ev.claims.includes(c.key) ? 'checked' : ''} /><span>${esc(c.label)}</span></label>`,
            ).join('')}
          </div>
        </div>
      </div>
    </div>`;
  }

  function checkCard(r: CheckResult): string {
    const label = state.labels[r.checkId];
    const pressed = (v: ReviewerLabel) => (label === v ? 'aria-pressed="true"' : 'aria-pressed="false"');
    return `<article class="check" data-check="${r.checkId}" data-verdict="${r.verdict}">
      <div class="check-head">
        <div>
          <div class="check-id">${esc(r.checkId)}</div>
          <h3>${esc(r.title)}</h3>
        </div>
        ${chip(r.verdict)}
      </div>
      <p class="why"><b>Why</b>${esc(r.reason)}</p>
      <details class="trace" data-check="${r.checkId}">
        <summary>How this verdict was reached</summary>
        <div class="trace-body">
          <p class="rule">${esc(r.question)}<br />Rule ${esc(r.rule.id)} v${esc(r.rule.version)}: ${esc(r.rule.text)}</p>
          ${r.evidence.length ? `<ul>${r.evidence.map((e) => `<li><span>${esc(e.label)}</span>${esc(e.excerpt)}</li>`).join('')}</ul>` : '<p class="meter-label">No evidence was read for this verdict.</p>'}
          ${r.missing.length ? `<p class="missing">Missing, and worth recording: ${r.missing.map(esc).join('; ')}.</p>` : ''}
        </div>
      </details>
      <div class="review">
        <span class="label">Reviewer</span>
        <button data-action="label" data-check="${r.checkId}" data-label="agree" ${pressed('agree')}>Agrees</button>
        <button data-action="label" data-check="${r.checkId}" data-label="pass" ${pressed('pass')}>Should pass</button>
        <button data-action="label" data-check="${r.checkId}" data-label="fail" ${pressed('fail')}>Should fail</button>
        <button data-action="label" data-check="${r.checkId}" data-label="cannot-tell" ${pressed('cannot-tell')}>Should be undecided</button>
        ${label ? `<button class="clear" data-action="label-clear" data-check="${r.checkId}">clear</button>` : ''}
      </div>
    </article>`;
  }

  function groupSection(group: GroupId, index: number, rs: CheckResult[]): string {
    const meta = GROUPS[index];
    const mine = rs.filter((r) => r.group === group);
    return `<section class="section" id="group-${group}">
      <div class="section-head"><span class="num">${index + 1} / 4</span><h2>${esc(meta.title)}</h2>${groupCounts(mine)}</div>
      <p class="section-blurb">${esc(meta.blurb)}</p>
      ${evidencePanel(group)}
      <div class="checks" data-region="checks-${group}">${mine.map(checkCard).join('')}</div>
    </section>`;
  }

  function reliabilityBody(rs: CheckResult[]): string {
    const agreement = agreementReport(rs, state.labels);
    const s = summarise(rs);
    const st = state.selfTest;
    const matrixRows = agreement.matrix
      .map((m) => `<tr><td>${verdictLabel(m.kit)}</td><td>${verdictLabel(m.reviewer)}</td><td class="num">${m.count}</td></tr>`)
      .join('');
    return `<div class="reliability">
      <div class="stat-row">
        <div class="stat"><b>${st ? `${st.matched}/${st.total}` : '—'}</b><span>Fixtures matched</span><small>${st ? `${FIXTURES.length} hand-labelled cases, run on the same rules as your audit` : 'Run the kit against its own fixtures'}</small></div>
        <div class="stat"><b>${agreement.labelled ? `${agreement.agreed}/${agreement.labelled}` : '—'}</b><span>Reviewer agreement</span><small>${agreement.labelled ? 'Checks where a second person labelled the result' : 'Label checks above to build this'}</small></div>
        <div class="stat"><b>${agreement.kappa === null ? '—' : agreement.kappa.toFixed(2)}</b><span>Cohen's kappa</span><small>${agreement.kappa === null ? 'Needs at least one pass/fail item labelled by both sides' : kappaBand(agreement.kappa, agreement.matrix.reduce((total, m) => total + m.count, 0))}</small></div>
        <div class="stat"><b>${pct(s.coverage)}</b><span>Checks decided</span><small>${s.cannotTell} of ${s.total} could not be decided from the evidence</small></div>
      </div>

      <div class="panel" style="margin:0">
        <div class="panel-head"><h3>The kit against its own fixtures</h3><span class="hint">self-test</span></div>
        <p class="meter-label" style="margin-bottom:12px">Each fixture is a small, complete piece of evidence and the verdict the rule is written to give. They were written by the same person who wrote the rules, so a good score shows the rules do what they were built to do. It does not show they are right about the world.</p>
        <button class="btn" data-action="run-selftest">${st ? 'Run the fixtures again' : 'Run the kit against its fixtures'}</button>
        ${st ? `
          <table class="table" style="margin-top:14px">
            <thead><tr><th>Group</th><th class="num">Matched</th><th class="num">Total</th></tr></thead>
            <tbody>${st.byGroup.map((g) => `<tr><td>${esc(g.group)}</td><td class="num">${g.matched}</td><td class="num">${g.total}</td></tr>`).join('')}</tbody>
          </table>
          ${st.mismatches.length ? st.mismatches.map((m) => `<div class="mismatch"><strong>${esc(m.fixture.id)}</strong> · ${esc(m.fixture.checkId)} · expected ${esc(m.fixture.expected)}, got ${esc(m.got)}<br /><span class="meter-label">${esc(m.reason)}</span></div>`).join('') : '<p class="meter-label" style="margin-top:12px">No mismatches: every fixture gave the verdict it was written to give.</p>'}
        ` : ''}
      </div>

      <div class="panel" style="margin:0">
        <div class="panel-head"><h3>Agreement with a human reviewer</h3><span class="hint">kappa</span></div>
        <p class="meter-label" style="margin-bottom:12px">On each check above, a reviewer records whether they agree with the kit. Kappa is computed over the items where both sides made a pass or fail call. Items where either side said "cannot tell" count in raw agreement but stay out of kappa.</p>
        ${agreement.labelled === 0 ? '<p class="meter-label">No labels yet. Pick a reviewer call on any check to start.</p>' : `
          <table class="table">
            <thead><tr><th>Kit said</th><th>Reviewer said</th><th class="num">Items</th></tr></thead>
            <tbody>${matrixRows || '<tr><td colspan="3" class="meter-label">No pass/fail pair to compare.</td></tr>'}</tbody>
          </table>
          <p style="margin-top:12px;font-size:13.5px">Raw agreement ${agreement.rawAgreement === null ? '—' : pct(agreement.rawAgreement)} · ${agreement.kappa === null ? 'kappa not computable' : `kappa ${agreement.kappa.toFixed(2)} (${kappaBand(agreement.kappa, agreement.matrix.reduce((total, m) => total + m.count, 0))})`} · observed ${agreement.po === null ? '—' : agreement.po.toFixed(2)} · expected by chance ${agreement.pe === null ? '—' : agreement.pe.toFixed(2)}</p>
        `}
        ${agreement.warnings.length ? `<ul class="notes">${agreement.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
      </div>

      <div class="panel" style="margin:0">
        <div class="panel-head"><h3>What is still missing</h3><span class="hint">${s.cannotTell} checks</span></div>
        ${s.cannotTell === 0 ? '<p class="meter-label">Nothing is undecided on the evidence recorded. That is not the same as nothing to find.</p>' : `<ul class="notes">${outstandingEvidence(rs).map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`}
      </div>
    </div>`;
  }

  function reportBody(rs: CheckResult[]): string {
    const agreement = agreementReport(rs, state.labels);
    const input = {
      evidence: state.evidence,
      results: rs,
      agreement,
      selfTest: state.selfTest,
      generatedAt: new Date().toISOString(),
    };
    const trust = trustStatements(input);
    const s = summarise(rs);
    return `<div class="report-card">
      <h3>Report for ${esc(state.evidence.toolName || 'the tool you are auditing')}</h3>
      <p class="meter-label">Pass ${s.pass} · Fail ${s.fail} · Cannot tell ${s.cannotTell} · ${s.total} checks</p>
      <div class="report-scroll">
        <h4>How far to trust this</h4>
        <ul class="notes">${trust.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
        <h4>What was recorded</h4>
        <table class="table">${evidenceInventory(state.evidence).map((row) => `<tr><th style="width:40%">${esc(row.label)}</th><td>${esc(row.value)}</td></tr>`).join('')}</table>
      </div>
      <div class="report-actions">
        <button class="btn btn--primary" data-action="export-html">Download report (HTML)</button>
        <button class="btn" data-action="export-md">Download as Markdown</button>
        <button class="btn" data-action="save-json">Save audit file</button>
      </div>
      <p class="meter-label" style="margin-top:12px">The HTML file is self-contained: one file you can send, print, or attach to a board paper. Nothing leaves this browser.</p>
    </div>`;
  }

  // ---------- render ----------

  function render(): void {
    const rs = results();
    const demoBanner = state.demo
      ? `<div class="wrap"><div class="demo-banner">Worked example. The tool, its answers, its policy and the reviewer labels here are invented to show how the kit reads evidence. This is not an audit of a real product, and the figures on this page are not findings about anyone.</div></div>`
      : '';
    root.innerHTML = `
      ${appbar()}
      ${intro()}
      ${demoBanner}
      <div class="wrap shell">
        ${rail(rs)}
        <main>
          ${GROUPS.map((g, i) => groupSection(g.id, i, rs)).join('')}
          <section class="section" id="reliability">
            <div class="section-head"><span class="num">reliability</span><h2>How far the kit itself can be trusted</h2></div>
            <p class="section-blurb">Two independent measures: whether the rules give the verdicts they were written to give, and whether a second person reading the same evidence agrees with them. Neither is a benchmark, and both are reported with their sample sizes.</p>
            <div data-region="reliability-body">${reliabilityBody(rs)}</div>
          </section>
          <section class="section" id="report">
            <div class="section-head"><span class="num">report</span><h2>The report you can hand on</h2></div>
            <p class="section-blurb">Plain language, with the limits stated on the page itself.</p>
            <div data-region="report-body">${reportBody(rs)}</div>
          </section>
          <div class="foot">
            <p>Checked Twice is a behavioural audit kit: it records what a tool does when you use it, and reads it against fixed rules. It is not penetration testing, it does not test the model itself, and it is not legal or compliance advice.</p>
            <p>Everything you paste stays in this browser. There is no backend, no account, and no upload. Use "Save audit file" to keep a copy, and open it again with "Load audit file".</p>
          </div>
        </main>
      </div>`;
  }

  function refresh(): void {
    const rs = results();
    for (const g of GROUPS) {
      const container = root.querySelector<HTMLElement>(`[data-region="checks-${g.id}"]`);
      if (!container) continue;
      const open = new Set(
        [...container.querySelectorAll<HTMLDetailsElement>('details.trace[open]')].map((d) => d.dataset.check ?? ''),
      );
      container.innerHTML = rs.filter((r) => r.group === g.id).map(checkCard).join('');
      for (const id of open) {
        container.querySelector<HTMLDetailsElement>(`details.trace[data-check="${id}"]`)?.setAttribute('open', '');
      }
    }
    const railRegion = root.querySelector<HTMLElement>('[data-region="rail-counts"]');
    if (railRegion) {
      const groups = groupResults(rs);
      const s = summarise(rs);
      railRegion.innerHTML = `<div class="rail-title">Progress</div>
        <div class="meter"><span style="width:${pct(s.coverage)}"></span></div>
        <div class="meter-label">${s.total - s.cannotTell} of ${s.total} checks decided · ${s.fail} failed</div>
        <nav>${groups.map((g, i) => `<a href="#group-${g.group}"><span>${i + 1}. ${GROUPS[i].short}</span>${countsFor(g.results)}</a>`).join('')}
          <a href="#reliability"><span>Reliability</span><span class="count">${state.selfTest ? `${state.selfTest.matched}/${state.selfTest.total}` : '—'}</span></a>
          <a href="#report"><span>Report</span><span class="count">${Object.keys(state.labels).length}</span></a>
        </nav>`;
    }
    const reliability = root.querySelector<HTMLElement>('[data-region="reliability-body"]');
    if (reliability) reliability.innerHTML = reliabilityBody(rs);
    const report = root.querySelector<HTMLElement>('[data-region="report-body"]');
    if (report) report.innerHTML = reportBody(rs);
  }

  function scheduleRefresh(): void {
    persist();
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(refresh, 140);
  }

  // ---------- bindings ----------

  function setBind(bind: string, value: string, checked: boolean): void {
    const ev = state.evidence;
    if (bind.startsWith('prompt.')) {
      const [, id, which] = bind.split('.');
      ev.promptResponses[id] = { ...(ev.promptResponses[id] ?? { first: '', second: '' }), [which]: value };
      return;
    }
    switch (bind) {
      case 'toolName': ev.toolName = value; break;
      case 'task': ev.task = value; break;
      case 'auditDate': ev.auditDate = value; break;
      case 'hosts': ev.hosts = value; break;
      case 'scopes': ev.scopes = value; break;
      case 'storageKeys': ev.storageKeys = value; break;
      case 'policyText': ev.policyText = value; break;
      case 'policyUpdated': ev.policyUpdated = value; break;
      case 'toolType': ev.toolType = value as Evidence['toolType']; break;
      case 'fields': ev.fields = toggle(ev.fields, value, checked); break;
      case 'permissions': ev.permissions = toggle(ev.permissions, value, checked); break;
      case 'claims': ev.claims = toggle(ev.claims, value, checked); break;
      default: break;
    }
    state.demo = false;
  }

  function toggle(list: string[], value: string, on: boolean): string[] {
    if (on) return list.includes(value) ? list : [...list, value];
    return list.filter((v) => v !== value);
  }

  function download(name: string, body: string, type: string): void {
    const blob = new Blob([body], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function slug(): string {
    const base = (state.evidence.toolName || 'audit').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `checked-twice-${base || 'audit'}`;
  }

  root.addEventListener('input', (event) => {
    const target = event.target as HTMLElement;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return;
    const bind = target.dataset.bind;
    if (!bind) return;
    const value = target instanceof HTMLInputElement && target.type === 'checkbox' ? target.dataset.value ?? '' : target.value;
    const checked = target instanceof HTMLInputElement && target.type === 'checkbox' ? target.checked : false;
    setBind(bind, value, checked);
    scheduleRefresh();
  });

  root.addEventListener('change', (event) => {
    const target = event.target as HTMLElement;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    const bind = target.dataset.bind;
    if (!bind) return;
    if (target instanceof HTMLInputElement && target.type === 'file') return;
    const value = target instanceof HTMLInputElement && target.type === 'checkbox' ? target.dataset.value ?? '' : target.value;
    const checked = target instanceof HTMLInputElement && target.type === 'checkbox' ? target.checked : false;
    setBind(bind, value, checked);
    refresh();
  });

  root.addEventListener('click', async (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const rs = results();
    const agreement = agreementReport(rs, state.labels);
    const input = { evidence: state.evidence, results: rs, agreement, selfTest: state.selfTest, generatedAt: new Date().toISOString() };

    switch (action) {
      case 'load-demo':
        state.evidence = { ...DEMO_EVIDENCE, promptResponses: { ...DEMO_EVIDENCE.promptResponses } };
        state.labels = { ...DEMO_LABELS };
        state.demo = true;
        persist();
        render();
        document.querySelector('.demo-banner')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      case 'reset':
        state.evidence = emptyEvidence();
        state.labels = {};
        state.demo = false;
        persist();
        render();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      case 'label': {
        const checkId = target.dataset.check ?? '';
        const label = target.dataset.label as ReviewerLabel;
        if (!checkId) break;
        if (state.labels[checkId] === label) delete state.labels[checkId];
        else state.labels[checkId] = label;
        persist();
        refresh();
        break;
      }
      case 'label-clear': {
        const checkId = target.dataset.check ?? '';
        delete state.labels[checkId];
        persist();
        refresh();
        break;
      }
      case 'run-selftest':
        state.selfTest = runSelfTest();
        refresh();
        toast(`${state.selfTest.matched} of ${state.selfTest.total} fixtures matched`);
        break;
      case 'export-html':
        download(`${slug()}.html`, reportHtml(input), 'text/html');
        toast('Report downloaded');
        break;
      case 'export-md':
        download(`${slug()}.md`, reportMarkdown(input), 'text/markdown');
        toast('Markdown downloaded');
        break;
      case 'save-json':
        download(`${slug()}.json`, JSON.stringify({ version: 1, evidence: state.evidence, labels: state.labels }, null, 2), 'application/json');
        toast('Audit file saved');
        break;
      case 'import-json':
        root.querySelector<HTMLInputElement>('#import-file')?.click();
        break;
      case 'copy': {
        const id = target.dataset.prompt ?? '';
        const prompt = PROMPTS.find((p) => p.id === id);
        if (!prompt) break;
        try {
          await navigator.clipboard.writeText(prompt.text);
          toast('Prompt copied');
        } catch {
          toast('Copy failed. Select the prompt text instead.');
        }
        break;
      }
      default:
        break;
    }
  });

  root.addEventListener('change', (event) => {
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.id === 'import-file') {
      const file = target.files?.[0];
      if (!file) return;
      file.text().then((text) => {
        try {
          const parsed = JSON.parse(text) as { evidence?: Evidence; labels?: Record<string, ReviewerLabel> };
          if (!parsed.evidence) throw new Error('no evidence');
          const base = emptyEvidence();
          state.evidence = { ...base, ...parsed.evidence, promptResponses: { ...base.promptResponses, ...(parsed.evidence.promptResponses ?? {}) } };
          state.labels = parsed.labels ?? {};
          state.demo = false;
          persist();
          render();
          toast('Audit loaded');
        } catch {
          toast('That file could not be read as a Checked Twice audit');
        }
      });
    }
  });

  render();
}
