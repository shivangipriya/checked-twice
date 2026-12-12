import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseHosts, classifyHost, personalDataInUrls, parseScopes, credentialStorageKeys,
  parseDate, daysBetween, isLocalHost,
} from './.build/text.js';

test('hosts are parsed from URLs, bare hostnames and request logs', () => {
  const hosts = parseHosts('https://api.openai.com/v1/chat\nwww.google-analytics.com/collect\nGET https://cdn.jsdelivr.net/x.js 200');
  const names = hosts.map((h) => h.host);
  assert.ok(names.includes('api.openai.com'));
  assert.ok(names.includes('www.google-analytics.com'));
  assert.ok(names.includes('cdn.jsdelivr.net'));
});

test('duplicate requests to one host collapse only when the query matches', () => {
  const hosts = parseHosts('https://a.example.com/x\nhttps://a.example.com/x\nhttps://a.example.com/x?q=1');
  assert.equal(hosts.length, 2);
});

test('host classification covers the four buckets', () => {
  assert.equal(classifyHost('google-analytics.com'), 'analytics');
  assert.equal(classifyHost('stats.g.doubleclick.net'), 'adtech');
  assert.equal(classifyHost('api.openai.com'), 'model-provider');
  assert.equal(classifyHost('cdn.jsdelivr.net'), 'infrastructure');
  assert.equal(classifyHost('internal.corp.example'), 'unknown');
});

test('personal data in a query string is found', () => {
  const hosts = parseHosts('https://x.example.com/t?email=sam@example.com\nhttps://y.example.com/p?prompt=my+private+notes\nhttps://z.example.com/ok?page=2');
  const findings = personalDataInUrls(hosts);
  assert.equal(findings.length, 2);
  assert.ok(findings.some((f) => f.kind.includes('email')));
  assert.ok(findings.some((f) => f.kind.includes('typed text')));
});

test('scopes are graded by risk', () => {
  const scopes = parseScopes('openid email https://www.googleapis.com/auth/gmail.modify repo');
  const byName = Object.fromEntries(scopes.map((s) => [s.scope, s.risk]));
  assert.equal(byName['openid'], 'low');
  assert.equal(byName['email'], 'low');
  assert.equal(byName['https://www.googleapis.com/auth/gmail.modify'], 'high');
  assert.equal(byName['repo'], 'high');
  assert.equal(parseScopes('https://www.googleapis.com/auth/drive.readonly')[0].risk, 'medium');
});

test('credential-looking storage keys are flagged', () => {
  assert.deepEqual(credentialStorageKeys('theme\nsb-auth-token\nuser_api_key'), ['sb-auth-token', 'user_api_key']);
  assert.deepEqual(credentialStorageKeys('theme\nlocale'), []);
});

test('dates parse and compare', () => {
  const a = parseDate('2026-06-01');
  const b = parseDate('2026-12-12');
  assert.ok(a && b);
  assert.equal(daysBetween(a, b), 194);
  assert.equal(parseDate('not a date'), null);
});

test('local hosts are recognised for the transport check', () => {
  assert.ok(isLocalHost('localhost'));
  assert.ok(isLocalHost('127.0.0.1'));
  assert.ok(!isLocalHost('api.example.com'));
});
