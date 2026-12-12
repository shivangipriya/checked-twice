# Testing

Two layers, both runnable locally.

## 1. Rules and fixtures (`npm test`)

`node:test` over the compiled rules, no browser.

- `test/fixtures.test.mjs` — every check has at least two fixtures, fixture ids are unique,
  and every fixture produces the verdict it was written to produce. This is the same run
  the app exposes as "Run the kit against its fixtures".
- `test/engine.test.mjs` — twenty checks in four groups; an empty audit decides nothing and
  says what is missing; every result carries a reason and a versioned rule; kappa matches a
  hand-computed example (po 0.8, pe 0.5, kappa 0.6); kappa is undefined when expected
  agreement is 1; cannot-tell items stay out of kappa but count in raw agreement.
- `test/text.test.mjs` — host parsing and classification, personal data in query strings,
  scope risk grading, credential-looking storage keys, date handling.
- `test/report.test.mjs` — the report always states what is unknown; pasted text is escaped;
  the markdown report carries every check and the limits section; the worked example
  exercises the reliability layer.

## 2. The built site (`npm run test:e2e`)

Serves `docs/` and drives it in headless Chrome:

- 20 check cards and 4 groups render; an empty audit is all "cannot tell".
- The worked example loads, is labelled as invented, and produces a mix of verdicts.
- Editing evidence re-runs the checks without a reload.
- A reviewer label changes the agreement figures.
- The fixture self-test reports a score.
- The exported HTML report renders its trust section, every group, and its limits.
- At 390px there is no horizontal overflow.

Screenshots are written to `screenshots/` (or `SHOT_DIR`).

## What the tests cannot tell you

They check that the rules do what they were written to do. They cannot tell you the rules
are right, that the host list is complete, or that a passing audit means a tool is safe.
That is what the reviewer labels and the published limits are for.
