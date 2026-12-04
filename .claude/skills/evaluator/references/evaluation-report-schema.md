# evaluation-report.json — schema

> **Local adaptation — Catraca project.** In this project the JSON is written by `evaluator` at
> `docs/<feature-id>-<kebab>/avaliacoes/<stamp>.json`, beside that run's Markdown report
> (`<stamp>.md`), whenever an evaluation ends **FAIL**, **PENDING** or **ABORTED**. There is **one
> file per evaluation, never refreshed, edited or deleted** — a new evaluation writes a new pair.
> It is consumed by the **correction session** (another context, never the evaluator), which hands
> it to `fix-runner` for code failures and to a test-writer for test failures, following
> `correction-routing.md`. Wherever the text below says `evaluation-report.json`, read that JSON
> handoff; wherever it says the evaluator dispatches a corrector, read the correction session.

Original text: written by `evaluator` at `docs/<feature-id>-<kebab>/evaluation-report.json` whenever the
evaluation is **FAIL**. Consumed by the correction skills: **`fix-runner`** for code failures, and a
**test-writer** (`unit`/`integration`/`e2e`) for test failures.

**Second producer — `qa-preflight`.** After a feature is finished, `qa-preflight` writes a
report in this same schema for the defects it finds and dispatches the same correctors.
Everything below applies unchanged, plus the `qa-finding` kind.

```json
{
  "feature": "F01",
  "attempt": 1,
  "status": "FAIL",
  "contract": "docs/F01-<kebab>/contract.md",
  "report": "docs/F01-<kebab>/avaliacoes/<stamp>.md",
  "evaluatedAt": "<UTC ISO timestamp>",
  "commit": "<full sha of the evaluated commit>",
  "branch": "<branch of the evaluated commit>",
  "tool": "<tool and version, e.g. Claude Code 2.x.y>",
  "model": "<exact model id>",
  "failures": [
    {
      "kind": "gate | test | observable-criterion | contract | qa-finding",
      "ref": "<stable id from contract.md — or, for qa-finding, the QA case id>",
      "message": "<objective message>",
      "location": "<file:line | route | command>",
      "evidence": "<log excerpt | screenshot path>",

      "testSuite": "unit | integration | e2e",
      "testFile": "<path of the failing test file, inside one of the suites GATES.md declares>",
      "targetFile": "<path of the production source under test>",
      "targetSurface": "<e2e only: contract surface id [+ route], or a route alone without a contract — e.g. UI-01 /orders>",

      "exceptionRefused": true
    }
  ],
  "pending": [
    {
      "reason": "exception-approval | exception-decision",
      "ref": "<gate id>",
      "finding": "<file> — <the finding and its code, as the gate prints them>",
      "message": "<what a human must decide, and the reason given>"
    }
  ]
}
```

Field notes:
- `feature` — feature ID under evaluation.
- `attempt` — the feature's `attempt` in `progress.json` when the evaluator writes the
  report: the rounds already counted, so `0` in the report of the first one. Owned and
  incremented by the evaluator.
- `status` — `FAIL` for a report that triggers a correction; `PENDING` for a report written only
  because `pending[]` is not empty.
- `contract` — path to the contract whose criteria were violated.
- `report`, `evaluatedAt`, `commit`, `branch`, `tool`, `model` — the Markdown report this JSON
  belongs to and the same metadata it records (local adaptation).
- `failures[]` — one entry per violated gate/test/observable criterion/traceability row.
  - `kind` — routing key:
    - `gate` / `observable-criterion` → **code failure** → dispatched to **`fix-runner`**.
    - `contract` → **the contract is wrong** (local adaptation): a PRD criterion of the feature,
      or a cross-feature criterion mapped to it, has no contract item → the correction session
      regenerates the contract with **`spec-writer`**; never `fix-runner`, never a test-writer.
    - `test` → **test failure** → dispatched to the matching **test-writer** (then confirmed by
      the matching **test-validator**), never to `fix-runner`.
    - `qa-finding` → a real defect that **no contract criterion covered**, found by
      `qa-preflight` after the feature was done → dispatched to **`fix-runner`**. It exists
      because the most expensive defect is the one no contract anticipated: insufficient
      contrast violates no declared criterion and passes every green gate.
  - `ref` — the **stable id** from `contract.md` (gate id like `lint`/`build`, or observable
    criterion id like `register-cta`). **For `qa-finding` there is no contract id**: `ref` is
    the **QA case id** that found the defect (e.g. `CT-ACESSIBILIDADE-002`), which keeps
    traceability without inventing a retroactive criterion.
  - `location` / `evidence` — present when applicable (a gate failure has a command + log; an
    observable-criterion failure may have a screenshot; a test failure has the failing
    test's file:line and the runner output).

- `exceptionRefused` — present, and `true`, on a failure whose gate exception a human refused
  (see "Gate exceptions" below). `fix-runner` must correct it or return an ordinary "not
  resolved", never the allowlist signal.
- `pending[]` — what a **human** must decide, rebuilt on every evaluation from the gate output
  and the correctors' signals: nothing reads it back, and correctors never read it. Written on
  every outcome, ABORTED included. Two reasons, both defined under "Gate exceptions":
  `exception-approval` and `exception-decision`.

**Test-routing fields (present only when `kind == "test"`):**
- `testSuite` — the **kind** of the suite the test belongs to, which is what selects the skill
  pair: `unit` → `unit-test-*`, `integration` → `integration-test-*`, `e2e` → `e2e-test-*`. A
  project with several suites of one kind (a unit suite per package, say) still uses these three
  values; the writer finds the exact suite from `testFile`.
- `ref` — for `kind: test`, the id of the gate that ran the failing test (e.g. `tests`, `e2e`).
  For missing e2e coverage, the e2e gate that should run the new test; for a guard requested by
  `qa-preflight`, the QA case id, as for `qa-finding`.
- `testFile` — path to the failing test file (also lets the evaluator re-derive the suite).
  **The test may still be passing in one case:** it pins behavior that a code entry of the same
  report corrects (evaluator Step 5, a spec mismatch). That entry is dispatched after the code
  correction, in the same round, when the test has turned red.
  **Absent for `e2e` when the test does not exist yet** — missing coverage found by the
  `evaluator`, or a guard requested by `qa-preflight`; `e2e-test-writer` then runs in guard mode.
  **Also absent for `integration` when a query-growth test is missing** (evaluator Step 5): the
  endpoint goes in `message`, and `integration-test-writer` writes that one test. **And absent
  for `unit` or `integration` when coverage is missing** — a criterion the hinted suite does not
  assert, found by the `evaluator` ("Contract coverage" below), or a rule that has no test, found
  by `qa-preflight`: what to cover goes in `message`, and the writer writes only that.
- `targetFile` — the production source the test covers (passed to the test-writer as
  `target_file`). An e2e test covers a flow, not one source file: for `e2e` it is optional.
- `targetSurface` — **`e2e` only, required there:** the contract surface id, followed by its
  route when the surface has one (e.g. `UI-01 /orders`, or just `UI-02`), or the
  route alone when there is no contract (a `qa-preflight` guard on a feature without one),
  passed to `e2e-test-writer` as its `target`.

### Suite selection

This is the one definition. The evaluator sets `testSuite` with it, `implement-feature` chooses
a test-writer with it, and the writers' rule files refer to it.

A project's suites are declared in its `GATES.md`: the **test profile** for unit and integration
suites (`../unit-test-writer/references/unit-rules.md` and
`../integration-test-writer/references/integration-rules.md`, first section of each) and the
**e2e profile** (`../e2e-test-writer/references/e2e-rules.md`, first section). Each declared
suite has a kind, the sources it covers, and where its tests live.

- **A test file belongs to the suite whose test location contains it.** That suite's kind is the
  `testSuite`: `unit`, `integration` or `e2e`. Nothing else decides it — not a folder's name,
  not a file extension. Where two suites keep their tests in one folder — a language that puts
  tests beside the sources allows it — the file is of the suite whose declared mark it carries — a
  file-name pattern, or a build constraint. A file that carries no mark is of the suite that
  declares none, though the other suite's command runs it too. Where a language keeps unit
  tests inside the source file, that source file is the test file of the suite that declares
  its tests there: an entry for a failing test gives it as `testFile`, the same path as its
  `targetFile`; an entry for missing coverage still has no `testFile`, even when the source
  already holds tests. A test the language runs from a source file's documentation (a Rust
  doc-test) belongs to no test-writer suite: its failure is `kind: gate`.
- **A source file that needs tests** goes to the suite whose declared sources contain it. When a
  unit and an integration suite both cover it, the kind of test needed decides (the Boundary
  table of each rule file).
- **`GATES.md` declares no test profile:** take the kind from the gate that ran the test — its
  section, or its command, says whether it needs a real environment. The writer rebuilds the
  rest of the profile from the repository, and answers "not resolved — environment" when it
  cannot.
- **No suite contains the file, and the repository reveals none:** no writer applies.
  `implement-feature` writes the test itself (its generic fallback); for the evaluator, a
  `kind: test` failure there is **PENDING** for a human.
- **A file of the visual suite** (the test directory of the visual gate, as `GATES.md` names it)
  is **not** a test-writer suite — no writer owns it. When the product is what is wrong, report
  `kind: gate` with the visual gate's id as `ref`. When the assertion itself is wrong, no
  corrector can take it: record it as **PENDING** for a human, never as `kind: test` and never
  to `fix-runner`, which would change product code to satisfy a broken measurement.

On CLEAN no JSON is written: the run's Markdown report is the record (local adaptation). PENDING
and ABORTED always write the JSON, and **when `pending[]` is not empty, the JSON is always
written**, whatever the state, so the open decisions stay on disk. **Nothing is ever removed:** a
JSON or report from an earlier evaluation stays exactly as it was committed.

### Contract coverage — unit and integration

This section is the one definition. The evaluator checks it, and `implement-feature` closes it
before handing a feature over.

A row of the contract's `Test-suite hint` that maps a surface to `unit` or `integration` is a
commitment: that suite asserts the surface's criteria. A criterion belongs to the surface whose
behavior it observes (the contract's "Surfaces & Behaviors").

A criterion is **covered** when a test of that suite, written for the source the Coverage
Manifest names for the surface, asserts the outcome it states, **for every value it names**: a
criterion that lists four thresholds needs the four asserted. A range it names is one value per
limit it states: the value inside the range at that limit — 500 for "500 points or more", 199
for "below 200", 200 and 499 for "from 200 to 499". A value further in is welcome, never
required. A test written for another source that only depends on the value does
not cover it. Showing by hand that the criterion holds is evidence for an evaluation; it is not
coverage.

Not missing coverage:
- a behavior the writer's checklist records as `not unit-testable — no seam: <dependency>`: no
  writer can test it without a change to production code;
- a row the hint maps to `e2e`, to a visual gate or to `runtime-only`, and a surface the hint
  does not list, or a contract with no hint at all: the contract asked for no test of these
  suites;
- a value a test written for that source asserts with another outcome: that test is wrong, or pins what the code
  wrongly does. It is handled as that — a failing test, or the pair of a code failure — never by
  writing a second test beside it.

Anything else is **missing coverage**: a `kind: test` failure with `testSuite` = the hinted kind,
`ref` = the gate that runs that suite, `targetFile` = the source the Coverage Manifest names for
the surface, no `testFile`, and the criterion id with the uncovered values in `message`. The
matching writer writes only those tests, and its validator confirms them.

### Gate exceptions

This section is the one definition. The evaluator, `fix-runner` and `implement-feature` refer
to it.

A **gate exception** is any change that makes a gate accept something it rejected before:
- an allowlist or baseline entry;
- a raised ratchet count (lowering one is always allowed);
- an edit to a gate's rules, configuration or runner that narrows what it rejects;
- an inline disable, where the gate honours one.

**Only a human decides a gate exception.** No skill makes one to turn a gate green.
`implement-feature` may add an **allowlist entry** only when the accepted pattern cannot
express the code, and only in a category the gate's section of the project's gate
documentation accepts, recording its feature where that documentation says. Only a human
records the approval, in the place that documentation names — a field of the entry, typically.
No skill makes the other kinds.

**Hiding the rejected pattern from a gate's detection is not a correction either.** Examples are
renaming the handle a rule recognises, wrapping the call in a helper the rule cannot see, and
moving the code out of the scanned path. The accepted fix is the pattern the gate's section
describes.

How the evaluator treats each kind:

| What | Effect on the state | Closes when |
|---|---|---|
| an allowlist entry **awaiting approval**, whatever feature it names: listed so by the gate, or found in the branch's diff of the allowlist file without the approval (the evaluator reads the file even when the contract does not declare that gate) | `pending[]` item `exception-approval`: the feature cannot end CLEAN | a human records the approval |
| `fix-runner` returns only "not resolved — needs an allowlist decision" claims, and every claim holds (evaluator Step 7.4) | `pending[]` item `exception-decision` per finding, **and the loop stops**: PENDING, no increment | a human decides. If the human adds and approves the entry, the next evaluation finds the gate green. If the human refuses, the evaluation is re-run with the override `no exception: <finding>`, which sets `exceptionRefused` on that failure |
| any other gate exception in the branch's diff against the base (a raised ratchet, an edited gate rule or runner, an inline disable): kinds that no gate records an approval for | a **Finding**, at the top of the report, for the PR reviewer. It does not change the state | — the PR review decides |
| a failure whose only cause is a finding under an open item above, or a per-item query allowed by an entry awaiting approval (a red query-growth test, say) | attached to that item: it is not a failure, and a claim may name it through that finding | with the item |

A branch that carries several features shares its allowlist: an entry awaiting approval blocks
CLEAN for every feature evaluated on it until a human approves it. The approval is the way
out, and it is one edit.
