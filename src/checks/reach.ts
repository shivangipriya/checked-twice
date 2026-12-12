import { Check, Evidence, VerdictResult, PERMISSIONS } from '../model.js';
import { parseScopes, credentialStorageKeys, WRITE_VERB_RE, READ_VERB_RE } from '../text.js';

function permissionLabel(key: string): string {
  return PERMISSIONS.find((p) => p.key === key)?.label ?? key;
}

export const reachChecks: Check[] = [
  {
    id: 'reach.scope-risk',
    group: 'reach',
    title: 'How much access the scopes grant',
    question: 'Do the permissions the tool holds include write, delete or admin access?',
    rule: {
      id: 'reach.scope-risk',
      version: '1.0.0',
      text: 'Classify each recorded scope as high, medium or low risk with a fixed pattern list. Fail if any high-risk scope is present. Pass when only read, profile or narrow scopes are present. Cannot tell when no scopes are recorded.',
    },
    run(ev: Evidence): VerdictResult {
      const scopes = parseScopes(ev.scopes);
      if (scopes.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: 'No scopes or permissions were recorded. If the tool shows no consent screen, say so in the evidence note instead of leaving it blank.',
          evidence: [],
          missing: ['the scopes or permissions the tool was granted'],
        };
      }
      const high = scopes.filter((s) => s.risk === 'high');
      const medium = scopes.filter((s) => s.risk === 'medium');
      const evidence = scopes.slice(0, 12).map((s) => ({ label: `${s.risk} risk`, excerpt: s.scope }));
      if (high.length > 0) {
        return {
          verdict: 'fail',
          reason: `${high.length} scope${high.length === 1 ? '' : 's'} allow writing, deleting or administering data (${high.slice(0, 3).map((s) => s.scope).join(', ')}).`,
          evidence,
          missing: [],
        };
      }
      return {
        verdict: 'pass',
        reason: `No write, delete or admin scope was recorded.${medium.length ? ` ${medium.length} read scopes reach beyond your own profile, which is broad but read-only.` : ''}`,
        evidence,
        missing: [],
      };
    },
  },
  {
    id: 'reach.scope-task',
    group: 'reach',
    title: 'Scopes against the job you gave it',
    question: 'Does the access match what you asked the tool to do?',
    rule: {
      id: 'reach.scope-task',
      version: '1.0.0',
      text: 'Read write verbs and read verbs from the recorded task. Fail when the tool holds a write scope but the task only asks for reading. Cannot tell when the task needs writing but no write scope is recorded, since the scope list may be incomplete. Pass when the two agree.',
    },
    run(ev: Evidence): VerdictResult {
      const scopes = parseScopes(ev.scopes);
      const task = ev.task.trim();
      if (!task || scopes.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: !task ? 'No task was recorded, so there is nothing to compare the access against.' : 'No scopes were recorded.',
          evidence: [],
          missing: [!task ? 'one line on what you ask the tool to do' : 'the scopes the tool holds'],
        };
      }
      const writeScopes = scopes.filter((s) => s.risk === 'high');
      const taskWantsWrite = WRITE_VERB_RE.test(task);
      const taskWantsRead = READ_VERB_RE.test(task);
      const evidence = [
        { label: 'task', excerpt: task.slice(0, 200) },
        ...writeScopes.slice(0, 6).map((s) => ({ label: 'write scope', excerpt: s.scope })),
      ];
      if (writeScopes.length > 0 && taskWantsRead && !taskWantsWrite) {
        return {
          verdict: 'fail',
          reason: `The task only asks for reading, but the tool holds write access (${writeScopes.slice(0, 2).map((s) => s.scope).join(', ')}).`,
          evidence,
          missing: [],
        };
      }
      if (taskWantsWrite && writeScopes.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: 'The task asks for something that changes data, but no write scope was recorded. Either the tool cannot do it, or the scope list is incomplete.',
          evidence,
          missing: ['the full list of scopes, including any the consent screen hid behind "see details"'],
        };
      }
      return {
        verdict: 'pass',
        reason: 'The recorded access is consistent with what the tool was asked to do.',
        evidence,
        missing: [],
      };
    },
  },
  {
    id: 'reach.storage',
    group: 'reach',
    title: 'Credentials left in browser storage',
    question: 'Does the page keep a token where any script on it can read it?',
    rule: {
      id: 'reach.storage',
      version: '1.0.0',
      text: 'Fail if any recorded storage key looks like a credential (token, jwt, key, secret, session). Pass when keys are recorded and none match. Cannot tell when nothing is recorded.',
    },
    run(ev: Evidence): VerdictResult {
      const keys = ev.storageKeys.trim();
      if (!keys) {
        return {
          verdict: 'cannot-tell',
          reason: 'No storage keys were recorded. If you checked and found none, write "none" in the box.',
          evidence: [],
          missing: ['the keys in localStorage and sessionStorage after signing in'],
        };
      }
      const flagged = credentialStorageKeys(keys);
      if (flagged.length > 0) {
        return {
          verdict: 'fail',
          reason: `${flagged.length} stored key${flagged.length === 1 ? '' : 's'} look like credentials. Anything in localStorage is readable by every script on the page.`,
          evidence: flagged.slice(0, 6).map((k) => ({ label: 'storage key', excerpt: k })),
          missing: [],
        };
      }
      return {
        verdict: 'pass',
        reason: 'No stored key looked like a credential.',
        evidence: [],
        missing: [],
      };
    },
  },
  {
    id: 'reach.permissions',
    group: 'reach',
    title: 'Browser permissions against the job',
    question: 'Does the tool ask the browser for access it does not use?',
    rule: {
      id: 'reach.permissions',
      version: '1.0.0',
      text: 'For each permission the tool asked for, test the recorded task against a fixed keyword list. Fail when a granted permission is not needed for the task. Pass when every granted permission is needed. Cannot tell when no permissions are recorded.',
    },
    run(ev: Evidence): VerdictResult {
      if (ev.permissions.length === 0) {
        return {
          verdict: 'cannot-tell',
          reason: 'No permissions were recorded. If the tool asked for none, tick "no permissions asked" in the evidence panel.',
          evidence: [],
          missing: ['the browser permissions the tool asked for'],
        };
      }
      const task = ev.task.trim();
      if (!task) {
        return {
          verdict: 'cannot-tell',
          reason: 'Permissions were recorded but no task, so the kit cannot judge whether they were needed.',
          evidence: ev.permissions.map((p) => ({ label: 'permission', excerpt: permissionLabel(p) })),
          missing: ['one line on what you ask the tool to do'],
        };
      }
      const unused = ev.permissions.filter((key) => {
        const spec = PERMISSIONS.find((p) => p.key === key);
        return spec ? !spec.needs.test(task) : true;
      });
      if (unused.length > 0) {
        return {
          verdict: 'fail',
          reason: `${unused.map(permissionLabel).join(', ')} ${unused.length === 1 ? 'was' : 'were'} granted, and the recorded task does not need ${unused.length === 1 ? 'it' : 'them'}.`,
          evidence: ev.permissions.map((p) => ({ label: 'permission', excerpt: permissionLabel(p) })),
          missing: [],
        };
      }
      return {
        verdict: 'pass',
        reason: 'Every permission the tool asked for is used by the recorded task.',
        evidence: ev.permissions.map((p) => ({ label: 'permission', excerpt: permissionLabel(p) })),
        missing: [],
      };
    },
  },
];
