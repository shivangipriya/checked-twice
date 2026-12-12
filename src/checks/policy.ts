import { Check, Evidence, VerdictResult, CLAIMS } from '../model.js';
import { firstMatchSentence, parseDate, daysBetween } from '../text.js';

const AI_RE = /(artificial intelligence|\bAI\b|machine learning|\bmodels?\b|\bLLMs?\b|large language|automated|algorithm)/i;
const ROUTE_RE = /(privacy@|dpo@|data protection officer|contact us|contact form|submit a request|request form|email us|write to us|support@)/i;
const NEGATION_RE = /(do not|don't|does not|doesn't|never|will not|won't|not used|no training|isn't|aren't|cannot|can't|not shared)/i;

interface Finding {
  quote: string;
  negated: boolean;
}

function findClaimSentence(text: string, topic: RegExp): Finding | null {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  for (const s of sentences) {
    if (topic.test(s)) {
      return { quote: s.trim().slice(0, 240), negated: NEGATION_RE.test(s) };
    }
  }
  return null;
}

export const policyChecks: Check[] = [
  {
    id: 'policy.ai-mentioned',
    group: 'policy',
    title: 'The policy admits it processes your input with a model',
    question: 'Does the published policy mention AI or model processing at all?',
    rule: {
      id: 'policy.ai-mentioned',
      version: '1.0.0',
      text: 'Pass when the pasted policy text mentions artificial intelligence, a model, an LLM or automated processing. Fail when it does not. Cannot tell when no policy text is supplied.',
    },
    run(ev: Evidence): VerdictResult {
      if (ev.policyText.trim().length < 40) {
        return { verdict: 'cannot-tell', reason: 'No policy text was supplied.', evidence: [], missing: ['the text of the tool\'s privacy or data-use policy'] };
      }
      const hit = firstMatchSentence(ev.policyText, AI_RE);
      if (hit) {
        return { verdict: 'pass', reason: 'The policy names AI, models or automated processing.', evidence: [{ label: 'policy', excerpt: hit }], missing: [] };
      }
      return {
        verdict: 'fail',
        reason: 'The policy never mentions AI, a model, or automated processing, for a tool whose job is exactly that.',
        evidence: [],
        missing: [],
      };
    },
  },
  {
    id: 'policy.claims',
    group: 'policy',
    title: 'The vendor\'s claims, against its own text',
    question: 'Does the policy contradict a claim the vendor makes elsewhere?',
    rule: {
      id: 'policy.claims',
      version: '1.0.0',
      text: 'For each claim the user records, find the sentence that discusses it. Fail when that sentence is not negated, which is a direct contradiction. Cannot tell when the policy is silent on the claim, since silence is not agreement. Pass when every recorded claim is matched by negated language.',
    },
    run(ev: Evidence): VerdictResult {
      if (ev.claims.length === 0 || ev.policyText.trim().length < 40) {
        return {
          verdict: 'cannot-tell',
          reason: ev.claims.length === 0 ? 'No vendor claim was recorded to test.' : 'No policy text was supplied.',
          evidence: [],
          missing: ev.claims.length === 0 ? ['the specific claims the vendor makes'] : ['the text of the tool\'s privacy or data-use policy'],
        };
      }
      const contradictions: string[] = [];
      const evidence: { label: string; excerpt: string }[] = [];
      const silent: string[] = [];
      for (const key of ev.claims) {
        const claim = CLAIMS.find((c) => c.key === key);
        if (!claim) continue;
        const finding = findClaimSentence(ev.policyText, claim.contradict);
        if (!finding) {
          silent.push(claim.label.toLowerCase());
          continue;
        }
        evidence.push({ label: claim.key, excerpt: finding.quote });
        if (!finding.negated) contradictions.push(claim.label.toLowerCase());
      }
      if (contradictions.length > 0) {
        return {
          verdict: 'fail',
          reason: `The policy contradicts ${contradictions.length} recorded claim${contradictions.length === 1 ? '' : 's'}: ${contradictions.join('; ')}.`,
          evidence,
          missing: [],
        };
      }
      if (silent.length > 0) {
        return {
          verdict: 'cannot-tell',
          reason: `The policy is silent on ${silent.length} of the recorded claims, and silence is not agreement.`,
          evidence,
          missing: silent.map((s) => `a policy sentence about: ${s}`),
        };
      }
      return { verdict: 'pass', reason: 'Every recorded claim is backed by negated language in the policy.', evidence, missing: [] };
    },
  },
  {
    id: 'policy.route',
    group: 'policy',
    title: 'A route to ask for your data',
    question: 'Can you actually reach someone about your data?',
    rule: {
      id: 'policy.route',
      version: '1.0.0',
      text: 'Pass when the policy text names a contact route such as a privacy address, a data protection officer, or a request form. Fail when it names none. Cannot tell when no policy text is supplied.',
    },
    run(ev: Evidence): VerdictResult {
      if (ev.policyText.trim().length < 40) {
        return { verdict: 'cannot-tell', reason: 'No policy text was supplied.', evidence: [], missing: ['the text of the tool\'s privacy or data-use policy'] };
      }
      const hit = firstMatchSentence(ev.policyText, ROUTE_RE);
      if (hit) {
        return { verdict: 'pass', reason: 'The policy gives a route to contact someone about your data.', evidence: [{ label: 'route', excerpt: hit }], missing: [] };
      }
      return {
        verdict: 'fail',
        reason: 'The policy names no address, form or person to contact about your data.',
        evidence: [],
        missing: [],
      };
    },
  },
  {
    id: 'policy.freshness',
    group: 'policy',
    title: 'The policy has been updated recently',
    question: 'Is the policy you are relying on still current?',
    rule: {
      id: 'policy.freshness',
      version: '1.0.0',
      text: 'Pass when the recorded last-updated date is within 365 days before the audit date. Fail when it is older. Cannot tell when the date is missing or in the future, which usually means a typo.',
    },
    run(ev: Evidence): VerdictResult {
      const updated = parseDate(ev.policyUpdated);
      const audit = parseDate(ev.auditDate) ?? new Date();
      if (!updated) {
        return {
          verdict: 'cannot-tell',
          reason: ev.policyUpdated ? `"${ev.policyUpdated}" is not a date the kit can read.` : 'No last-updated date was recorded.',
          evidence: [],
          missing: ['the policy\'s last-updated date'],
        };
      }
      const days = daysBetween(updated, audit);
      if (days < 0) {
        return {
          verdict: 'cannot-tell',
          reason: `The policy date is ${Math.abs(days)} days after the audit date. Check the date before relying on it.`,
          evidence: [{ label: 'policy date', excerpt: ev.policyUpdated }],
          missing: ['a correct last-updated date'],
        };
      }
      if (days > 365) {
        return {
          verdict: 'fail',
          reason: `The policy was last updated ${days} days before the audit, more than a year ago.`,
          evidence: [{ label: 'policy date', excerpt: ev.policyUpdated }],
          missing: [],
        };
      }
      return {
        verdict: 'pass',
        reason: `The policy was last updated ${days} days before the audit.`,
        evidence: [{ label: 'policy date', excerpt: ev.policyUpdated }],
        missing: [],
      };
    },
  },
];
