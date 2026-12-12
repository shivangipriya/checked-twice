// Small, dependency-free parsers. Every check reads the world through these,
// so they are the first place to look when a verdict looks wrong.

export type HostClass = 'adtech' | 'analytics' | 'model-provider' | 'infrastructure' | 'unknown';

const HOST_CLASSES: { cls: HostClass; domains: string[] }[] = [
  {
    cls: 'adtech',
    domains: [
      'doubleclick.net', 'googlesyndication.com', 'googleadservices.com', 'facebook.net',
      'connect.facebook.com', 'adsrvr.org', 'criteo.com', 'taboola.com', 'outbrain.com',
      'ads.linkedin.com', 'px.ads.linkedin.com', 'ads-twitter.com', 'tiktok.com', 'snapchat.com',
      'adroll.com', 'quantserve.com', 'rubiconproject.com', 'pubmatic.com', 'amazon-adsystem.com',
    ],
  },
  {
    cls: 'analytics',
    domains: [
      'google-analytics.com', 'analytics.google.com', 'googletagmanager.com', 'segment.io',
      'segment.com', 'mixpanel.com', 'amplitude.com', 'posthog.com', 'hotjar.com', 'hotjar.io',
      'fullstory.com', 'heap.io', 'heapanalytics.com', 'plausible.io', 'matomo.cloud',
      'clarity.ms', 'sentry.io', 'bugsnag.com', 'datadoghq.com', 'newrelic.com',
    ],
  },
  {
    cls: 'model-provider',
    domains: [
      'api.openai.com', 'openai.com', 'anthropic.com', 'generativelanguage.googleapis.com',
      'api.cohere.ai', 'cohere.com', 'api.mistral.ai', 'huggingface.co', 'api.together.xyz',
      'openrouter.ai', 'api.groq.com', 'api.perplexity.ai', 'replicate.com', 'openai.azure.com',
      'bedrock-runtime', 'api.fireworks.ai', 'api.deepinfra.com', 'api.deepseek.com',
    ],
  },
  {
    cls: 'infrastructure',
    domains: [
      'cloudflare.com', 'cloudflareinsights.com', 'cdn.jsdelivr.net', 'unpkg.com', 'jsdelivr.net',
      'fastly.net', 'akamai.net', 'akamaized.net', 'cloudfront.net', 'gstatic.com',
      'googleapis.com', 'googleusercontent.com', 'amazonaws.com', 'azureedge.net',
      'fonts.gstatic.com', 'fonts.googleapis.com', 'vercel.com', 'netlify.app', 'github.io',
    ],
  },
];

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith('.' + domain) || host.includes(domain);
}

export function classifyHost(host: string): HostClass {
  const h = host.toLowerCase();
  for (const bucket of HOST_CLASSES) {
    for (const domain of bucket.domains) {
      if (matchesDomain(h, domain)) return bucket.cls;
    }
  }
  return 'unknown';
}

export interface ParsedHost {
  host: string;
  raw: string;
  cls: HostClass;
  scheme: string;
  query: string;
}

// Accepts a pasted list of URLs, hostnames, or a copy of the browser's request
// log. One entry per line is the documented way in; anything URL-shaped is
// still picked up.
export function parseHosts(text: string): ParsedHost[] {
  const out: ParsedHost[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const urlMatch = line.match(/(https?:\/\/[^\s"'<>)]+)/i);
    const bareMatch = line.match(/\b((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(\/[^\s"'<>)]*)?/i);
    let scheme = '';
    let host = '';
    let query = '';
    let raw = line;
    if (urlMatch) {
      raw = urlMatch[1];
      try {
        const u = new URL(raw);
        scheme = u.protocol.replace(':', '');
        host = u.hostname.toLowerCase();
        query = u.search.replace(/^\?/, '');
      } catch {
        continue;
      }
    } else if (bareMatch) {
      host = bareMatch[1].toLowerCase();
      raw = bareMatch[0];
      const q = raw.indexOf('?');
      query = q === -1 ? '' : raw.slice(q + 1);
    }
    if (!host) continue;
    const key = host + '?' + query;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ host, raw, cls: classifyHost(host), scheme, query });
  }
  return out;
}

export function isLocalHost(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.local');
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const PHONE_RE = /(?:\+?\d[\d\s().-]{7,}\d)/;
const LONG_TOKEN_RE = /\b[a-f0-9]{24,}\b|\b[A-Za-z0-9_-]{32,}\b/;

export interface UrlFinding {
  host: string;
  kind: string;
  excerpt: string;
}

// Looks for personal or pasted content riding in a URL. Query strings land in
// server logs, proxies and referrers, so this is worth its own check.
export function personalDataInUrls(hosts: ParsedHost[]): UrlFinding[] {
  const findings: UrlFinding[] = [];
  for (const h of hosts) {
    if (!h.query) continue;
    const q = h.query;
    if (EMAIL_RE.test(q)) findings.push({ host: h.host, kind: 'an email address in the query string', excerpt: h.raw.slice(0, 160) });
    else if (PHONE_RE.test(q)) findings.push({ host: h.host, kind: 'a phone number in the query string', excerpt: h.raw.slice(0, 160) });
    else if (LONG_TOKEN_RE.test(q)) findings.push({ host: h.host, kind: 'a long identifier or token in the query string', excerpt: h.raw.slice(0, 160) });
    else if (/(^|&)(prompt|q|query|text|message|input|content|search)=[^&]{3,}/i.test(q)) {
      findings.push({ host: h.host, kind: 'typed text carried in the query string', excerpt: h.raw.slice(0, 160) });
    }
  }
  return findings;
}

export type ScopeRisk = 'high' | 'medium' | 'low';

export interface ParsedScope {
  scope: string;
  risk: ScopeRisk;
}

const HIGH_SCOPE_RE = /(write|delete|modify|manage|admin|\*|full|send|upload|create|edit|publish|repo\b|cloud-platform|mail\.google\.com|gmail\.modify|gmail\.send|drive\.file|sites\.|webmasters|script\.)/i;
const MEDIUM_SCOPE_RE = /(readonly|read|list|view|openid|offline_access|userinfo|profile|email\b)/i;
const LOW_SCOPE_RE = /^(openid|profile|email|userinfo\.profile|userinfo\.email)$/i;

export function parseScopes(text: string): ParsedScope[] {
  const parts = text
    .split(/[\s,;]+/)
    .map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .filter(Boolean);
  const out: ParsedScope[] = [];
  const seen = new Set<string>();
  for (const scope of parts) {
    if (seen.has(scope.toLowerCase())) continue;
    seen.add(scope.toLowerCase());
    let risk: ScopeRisk;
    if (LOW_SCOPE_RE.test(scope)) risk = 'low';
    else if (HIGH_SCOPE_RE.test(scope)) risk = 'high';
    else if (MEDIUM_SCOPE_RE.test(scope)) risk = 'medium';
    else risk = 'medium';
    out.push({ scope, risk });
  }
  return out;
}

export const WRITE_VERB_RE = /(send|create|update|edit|delete|post|upload|schedule|book|comment|invite|move|rename|organi[sz]e|write|draft|publish|remove|change|add)/i;
export const READ_VERB_RE = /(read|summar|find|search|look|check|review|answer|explain|compare|list|extract|analyse|analyze|understand|draft me|help me)/i;

const CREDENTIAL_KEY_RE = /(token|jwt|bearer|api[_-]?key|apikey|secret|auth|session|credential|password|refresh)/i;

export function credentialStorageKeys(text: string): string[] {
  return text
    .split(/\r?\n|,|;/)
    .map((s) => s.trim())
    .filter((s) => s && CREDENTIAL_KEY_RE.test(s));
}

export function hasAny(text: string, words: RegExp): boolean {
  return words.test(text);
}

export function firstMatchSentence(text: string, words: RegExp): string {
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  for (const s of sentences) {
    if (words.test(s)) return s.trim().slice(0, 220);
  }
  return '';
}

export function parseDate(value: string): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const d = new Date(Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])));
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function daysBetween(earlier: Date, later: Date): number {
  return Math.round((later.getTime() - earlier.getTime()) / 86_400_000);
}

export function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}
