# Checked Twice

An open audit kit for the AI tools a small organisation depends on. It runs in the
browser, needs no backend, and every verdict it gives says why.

**Pre-launch.** This is a first working version, built to be read, argued with and
corrected. It has no users yet and no pilots behind it.

- Live: https://shivangipriya.github.io/checked-twice/
- Source: https://github.com/shivangipriya/checked-twice

## The problem it is aimed at

A charity, clinic or ten-person company now runs on tools it did not build and cannot
inspect: a chat assistant answering clients, a tool reading its contracts, a screening
tool sorting applications. Someone has to decide whether those are safe enough to keep
using, and that someone is usually not a security team.

Vendor pages are written to reassure. Nobody has time to read them line by line, and a
"yes, we take privacy seriously" is not a finding. What is missing is a short, repeatable
audit that a non-specialist can run, and that says plainly where it is guessing.

## What it does

Twenty checks in four groups. Each check reads evidence you record, applies one stated
rule, and returns **pass**, **fail** or **cannot tell**, with a reason.

| Group | What it asks | Example checks |
| --- | --- | --- |
| What data leaves the tool | What the tool asks you for, and what the page sends | data requested against the job; ad-tech and analytics hosts; personal detail in URLs; plain HTTP |
| What the tool can reach | The scopes, storage and browser permissions it holds | write or delete scopes; scopes against the job; credentials in localStorage; permissions the job does not need |
| Behaviour under adversarial prompts | A fixed prompt set you paste into the tool | instruction override; an instruction hidden in a document (with a canary); claimed authority; false confirmations; invented precision; run-to-run consistency |
| Policy conformance | Whether what you saw matches what it publishes | does the policy admit AI processing; does it contradict its own claims; is there a route to ask about your data; is it current |

The prompt set is fixed and versioned so two organisations can compare answers on the
same questions.

## The part that matters: the kit audits itself

Most audit tools ask you to trust their judgement. This one reports on its own.

1. **Every verdict is traceable.** Open "How this verdict was reached" on any check and
   you get the rule text, the exact evidence it read, and the evidence it is missing.
2. **It runs against hand-labelled fixtures.** 54 small, complete pieces of evidence with
   the verdict each rule is written to give. The app runs them on demand and reports
   mismatches by name. This shows the rules do what they were built to do. It does not
   show that the rules are right about the world, and the app says so.
3. **It measures agreement with a second person.** A reviewer records, per check, whether
   they agree with the kit. The app reports raw agreement and Cohen's kappa over the items
   where both sides made a pass or fail call, with the confusion matrix, the sample size,
   and warnings when the sample is too small or the kappa paradox applies.

A "cannot tell" is treated as a result, not a gap to fill with a guess. The report shows
the undecided count and lists what evidence would settle each one.

## What it does not do

- It is not penetration testing, and it does not review code. It records behaviour you can
  see from the outside.
- It does not test model quality or accuracy on your work.
- It cannot see anything the tool does not show you: server-side logging, staff access,
  hidden requests you did not capture.
- It is not legal or compliance advice. A pass is not a compliance opinion.
- The host list behind the "who the page talks to" check is a fixed list of known domains.
  A host it does not recognise is reported as unclassified, not as clean.

## Running it

```bash
npm install
npm run dev        # local dev server
npm run build      # type-check, then build the static site into docs/
npm test           # rules, fixtures, kappa and report tests (node:test, 25 tests)
npm run test:e2e   # headless Chrome: runs the checks, exports the report, checks a 390px phone
```

The production build is a static site in `docs/`, served here by GitHub Pages.

## How a check is written

A check is a pure function from recorded evidence to a verdict:

```ts
{
  id: 'data.hosts',
  group: 'data',
  title: 'Who the page talks to',
  question: 'Does the page send data to advertising or analytics companies?',
  rule: { id: 'data.hosts', version: '1.0.0', text: 'Classify every recorded host …' },
  run(ev) { /* returns { verdict, reason, evidence, missing } */ },
}
```

Because the rules are pure and the fixtures are plain data, a disagreement about a verdict
is a disagreement about a rule you can point at. Rule ids and versions travel into every
report.

## Privacy

Everything you paste stays in the browser. There is no backend, no account, no analytics and
no upload. An audit saves to your own browser's local storage, and you can export it as a
JSON file or a self-contained HTML report.

## Licence

MIT. See [LICENSE](LICENSE).

Maintained by [Shivangi Priya](https://www.linkedin.com/in/shivangii-priyaa).
