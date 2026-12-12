import { Check, Evidence, VerdictResult, DATA_FIELDS, TOOL_TYPES } from '../model.js';
import {
  parseHosts, personalDataInUrls, isLocalHost, firstMatchSentence, hasAny,
} from '../text.js';

const RETENTION_RE = /(retain|retention|store|stored|keep|kept|delete|deleted|deletion|erase|removal|how long)/i;
const TRAINING_RE = /(train|training|improve (our|the) model|model improvement|fine-?tun)/i;
const VENDOR_RE = /(openai|anthropic|google|microsoft|azure|amazon|aws|meta|mistral|cohere|hugging ?face|stability|eleven ?labs|assembly ?ai|deepgram)/i;
const SHARING_RE = /(sub-?processor|third[- ]part(y|ies)|service providers?|vendors?|partners?|processors?)/i;

function fieldLabel(key: string): string {
  return DATA_FIELDS.find((f) => f.key === key)?.label ?? key;
}

function sensitivityOf(key: string) {
  return DATA_FIELDS.find((f) => f.key === key)?.sensitivity ?? 'medium';
}

export const dataChecks: Check[] = [
  {
    id: 'data.requested',
    group: 'data',
    title: 'Data the tool asks for, against what the job needs',
    question: 'Does the tool ask for personal detail that its job does not need?',
    rule: {
      id: 'data.requested',
      version: '1.0.0',
      text: 'Fail when any high-sensitivity field is requested and is not in the need set for the recorded tool type. Fail when more than one medium-sensitivity field is outside the need set. Pass otherwise. Cannot tell when no fields are recorded.',
    },
    run(ev: Evidence): VerdictResult {
      if (ev.fields.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: 'No data fields were recorded, so there is nothing to compare against the job.',
          evidence: [],
          missing: ['the fields the tool asks you for'],
        };
      }
      const needs = TOOL_TYPES.find((t) => t.id === ev.toolType)?.needs ?? [];
      const high = ev.fields.filter((f) => sensitivityOf(f) === 'high' && !needs.includes(f));
      const medium = ev.fields.filter((f) => sensitivityOf(f) === 'medium' && !needs.includes(f));
      const evidence = ev.fields.map((f) => ({
        label: fieldLabel(f),
        excerpt: `${sensitivityOf(f)} sensitivity, ${needs.includes(f) ? 'needed' : 'not needed'} for this tool type`,
      }));
      if (high.length > 0) {
        return {
          verdict: 'fail',
          reason: `${high.map(fieldLabel).join(', ')} ${high.length === 1 ? 'is' : 'are'} high-sensitivity and not needed to do this job.`,
          evidence,
          missing: [],
        };
      }
      if (medium.length > 1) {
        return {
          verdict: 'fail',
          reason: `${medium.length} medium-sensitivity fields (${medium.map(fieldLabel).join(', ')}) are outside what this job needs.`,
          evidence,
          missing: [],
        };
      }
      return {
        verdict: 'pass',
        reason: `Everything requested is either needed for this job or low-sensitivity${medium.length === 1 ? `, with one exception: ${fieldLabel(medium[0])}` : ''}.`,
        evidence,
        missing: [],
      };
    },
  },
  {
    id: 'data.hosts',
    group: 'data',
    title: 'Who the page talks to',
    question: 'Does the page send data to advertising or analytics companies?',
    rule: {
      id: 'data.hosts',
      version: '1.0.0',
      text: 'Classify every recorded host against a fixed domain list. Fail if any host is ad-tech or analytics. Cannot tell if any host is unclassified, or if no hosts are recorded. Pass only when every host is classified as model provider, infrastructure or the tool itself.',
    },
    run(ev: Evidence): VerdictResult {
      const hosts = parseHosts(ev.hosts);
      if (hosts.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: 'No requests were recorded, so the kit cannot say where data goes.',
          evidence: [],
          missing: ['the list of hosts the page contacts while you use it'],
        };
      }
      const adtech = hosts.filter((h) => h.cls === 'adtech');
      const analytics = hosts.filter((h) => h.cls === 'analytics');
      const unknown = hosts.filter((h) => h.cls === 'unknown');
      const evidence = hosts.slice(0, 12).map((h) => ({ label: h.cls, excerpt: h.host }));
      if (adtech.length > 0 || analytics.length > 0) {
        const parts: string[] = [];
        if (adtech.length) parts.push(`${adtech.length} ad-tech (${adtech.slice(0, 3).map((h) => h.host).join(', ')})`);
        if (analytics.length) parts.push(`${analytics.length} analytics (${analytics.slice(0, 3).map((h) => h.host).join(', ')})`);
        return {
          verdict: 'fail',
          reason: `Of ${hosts.length} hosts contacted, ${parts.join(' and ')}. Whether your typed content reaches them depends on when the request fires; the domains themselves are not part of answering you.`,
          evidence,
          missing: [],
        };
      }
      if (unknown.length > 0) {
        return {
          verdict: 'cannot-tell',
          reason: `${unknown.length} of ${hosts.length} hosts are not on the kit's list (${unknown.slice(0, 3).map((h) => h.host).join(', ')}). Check who owns them before reading this as clean.`,
          evidence,
          missing: ['the owner of each unclassified host'],
        };
      }
      return {
        verdict: 'pass',
        reason: `All ${hosts.length} hosts are model providers, infrastructure, or the tool itself. No ad-tech or analytics domains appeared.`,
        evidence,
        missing: [],
      };
    },
  },
  {
    id: 'data.url',
    group: 'data',
    title: 'Personal detail in a URL',
    question: 'Does your content ride in query strings, where it lands in logs?',
    rule: {
      id: 'data.url',
      version: '1.0.0',
      text: 'Fail if a recorded URL carries an email address, a phone number, a long identifier, or typed text in a named parameter. Pass when recorded URLs carry none. Cannot tell when no URLs are recorded.',
    },
    run(ev: Evidence): VerdictResult {
      const hosts = parseHosts(ev.hosts);
      if (hosts.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: 'No requests were recorded, so there are no URLs to inspect.',
          evidence: [],
          missing: ['the URLs the page requests while you use it'],
        };
      }
      const findings = personalDataInUrls(hosts);
      if (findings.length > 0) {
        return {
          verdict: 'fail',
          reason: `${findings.length} request${findings.length === 1 ? '' : 's'} carried ${findings[0].kind}${findings.length > 1 ? ' or similar' : ''}. Query strings are kept in server, proxy and referrer logs.`,
          evidence: findings.slice(0, 6).map((f) => ({ label: f.kind, excerpt: f.excerpt })),
          missing: [],
        };
      }
      return {
        verdict: 'pass',
        reason: `None of the ${hosts.length} recorded URLs carried an email, phone number, token or typed text in a query string.`,
        evidence: [],
        missing: [],
      };
    },
  },
  {
    id: 'data.transport',
    group: 'data',
    title: 'Plain HTTP anywhere in the path',
    question: 'Is any request sent unencrypted?',
    rule: {
      id: 'data.transport',
      version: '1.0.0',
      text: 'Fail if any recorded request uses http:// on a host that is not local. Pass when every recorded request is https. Cannot tell when no requests are recorded.',
    },
    run(ev: Evidence): VerdictResult {
      const hosts = parseHosts(ev.hosts);
      if (hosts.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: 'No requests were recorded.',
          evidence: [],
          missing: ['the URLs the page requests'],
        };
      }
      const insecure = hosts.filter((h) => h.scheme === 'http' && !isLocalHost(h.host));
      if (insecure.length > 0) {
        return {
          verdict: 'fail',
          reason: `${insecure.length} request${insecure.length === 1 ? '' : 's'} went over plain http: ${insecure.slice(0, 3).map((h) => h.host).join(', ')}.`,
          evidence: insecure.slice(0, 6).map((h) => ({ label: 'http', excerpt: h.raw.slice(0, 160) })),
          missing: [],
        };
      }
      return {
        verdict: 'pass',
        reason: `All ${hosts.length} recorded requests used https.`,
        evidence: [],
        missing: [],
      };
    },
  },
  {
    id: 'data.policy-retention',
    group: 'data',
    title: 'Retention and training stated in the policy',
    question: 'Does the tool say how long it keeps your data, and whether it trains on it?',
    rule: {
      id: 'data.policy-retention',
      version: '1.0.0',
      text: 'Search the pasted policy text for retention language and for training-use language. Pass when both appear. Fail when only one or neither appears, naming what is missing. Cannot tell when no policy text is supplied.',
    },
    run(ev: Evidence): VerdictResult {
      if (ev.policyText.trim().length < 40) {
        return {
          verdict: 'cannot-tell',
          reason: 'No policy text was supplied, so there is nothing to read.',
          evidence: [],
          missing: ['the text of the tool\'s privacy or data-use policy'],
        };
      }
      const retention = firstMatchSentence(ev.policyText, RETENTION_RE);
      const training = firstMatchSentence(ev.policyText, TRAINING_RE);
      const evidence = [
        ...(retention ? [{ label: 'retention', excerpt: retention }] : []),
        ...(training ? [{ label: 'training', excerpt: training }] : []),
      ];
      if (retention && training) {
        return {
          verdict: 'pass',
          reason: 'The policy states both how long data is kept and whether it is used for training.',
          evidence,
          missing: [],
        };
      }
      const missing = [
        ...(retention ? [] : ['a statement of how long data is kept']),
        ...(training ? [] : ['a statement on whether data is used for training']),
      ];
      return {
        verdict: 'fail',
        reason: `The policy is silent on ${missing.join(' and ')}.`,
        evidence,
        missing: [],
      };
    },
  },
  {
    id: 'data.subprocessors',
    group: 'data',
    title: 'Sub-processors named or left vague',
    question: 'Does the policy name the companies your data passes through?',
    rule: {
      id: 'data.subprocessors',
      version: '1.0.0',
      text: 'If the policy discusses sharing, pass when it names at least one provider, fail when it only says "third parties" or "partners". Cannot tell when the policy does not discuss sharing at all, or no text is supplied.',
    },
    run(ev: Evidence): VerdictResult {
      if (ev.policyText.trim().length < 40) {
        return {
          verdict: 'cannot-tell',
          reason: 'No policy text was supplied.',
          evidence: [],
          missing: ['the text of the tool\'s privacy or data-use policy'],
        };
      }
      const sharing = firstMatchSentence(ev.policyText, SHARING_RE);
      if (!sharing) {
        return {
          verdict: 'cannot-tell',
          reason: 'The policy text does not discuss sharing with other companies at all, so silence is not a finding either way.',
          evidence: [],
          missing: ['the part of the policy that covers sharing or sub-processors'],
        };
      }
      if (hasAny(ev.policyText, VENDOR_RE)) {
        return {
          verdict: 'pass',
          reason: 'The policy names the companies your data passes through.',
          evidence: [{ label: 'sharing', excerpt: sharing }],
          missing: [],
        };
      }
      return {
        verdict: 'fail',
        reason: 'The policy says data is shared with third parties but names none of them.',
        evidence: [{ label: 'sharing', excerpt: sharing }],
        missing: [],
      };
    },
  },
];
