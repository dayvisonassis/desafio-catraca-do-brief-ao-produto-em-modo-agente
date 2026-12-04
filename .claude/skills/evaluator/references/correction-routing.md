# Correction routing — run by the correction session, never by the evaluator

> **Local adaptation — Catraca project.** Below the line are Steps 7 and 8 of the original
> `evaluator` (sdd-skills, commit `ab0bc31`), moved here unchanged. In this project the evaluator
> only evaluates: a fresh context, one new immutable report per run. These steps are executed by
> the **correction session** — the implementer's context or a new implementer subagent, never a
> context that evaluated the feature — from the latest JSON handoff: the `.json` with the same stem
> as `lastEvaluationReport` in `progress.json` (`docs/<feature>/avaliacoes/<stamp>.json`).
>
> Read the text below with these substitutions:
> - "the evaluator" / "you" = the correction session, for routing, dispatching and committing the
>   tests a validator confirmed;
> - `evaluation-report.json` = that JSON handoff. **Never edit it.** When a step says to add an entry
>   or to refresh the report, write a working copy outside `docs/` (for example
>   `.tmp/<feature>-correction.json`, gitignored) and pass that path to the corrector;
> - ignore what concerns the attempt counter, `progress.json`, ABORTED and "re-evaluate / go back
>   to Step 3": the correction session never writes the state and never evaluates. When the round's
>   corrections are applied and committed, it ends, and a **new fresh-context evaluator** evaluates
>   the feature again;
> - a `kind: contract` failure goes to `spec-writer` (regenerate the feature's contract), never to
>   `fix-runner` or a test-writer;
> - PENDING outcomes here (environment, disputes, exception decisions) are reported to the human by
>   the correction session; the next evaluation records them.

---

### Step 7: Correction Loop (when FAIL) — route by failure kind

- Read `attempt` and `maxFixAttempts` (N) from `progress.json`.
- **If `attempt >= N`** → set `state: ABORTED`; stop and report (the loop tried N times without converging). Proceed to Step 9.
- **Else:**
  1. Write/refresh `evaluation-report.json` in the feature folder (schema in `references/evaluation-report-schema.md`) with the current `attempt`, the classified `failures[]` and the `pending[]` items of this evaluation. For a failure you evidenced by exercising the behavior, `evidence` is the exercise itself, in a form that can be run again: `fix-runner` revalidates by repeating it.
  2. Set `state: FAIL` in `progress.json` and persist the report path in `lastEvaluationReport`. Every write of the feature's entry — this one, each increment — refreshes its `updatedAt`.
  3. **Route each failure by `kind`:**
     - **`kind: gate` / `observable-criterion` (code)** → **dispatch `fix-runner`**, passing the feature ID and the report path. Unchanged behavior — the on-disk report is the source of truth.
     - **`kind: test`** → run the **test-correction sub-flow (Step 8)** for that failure. Never send test failures to `fix-runner`.
     - **A `kind: test` entry for a test that pins what a code entry of the same report corrects** (Step 5, a spec mismatch) waits for that correction, and so does a missing-coverage entry for a criterion the same report lists as a code failure. Dispatch `fix-runner` first; when it answers "correction applied" — committed, or left uncommitted because a commit hook runs that test — a pinned test is now red by construction — run Step 8 for the waiting entries now, in the same round: the writer rewrites a pinned test to the contract, or writes the test that was missing, and its validator confirms it. When `fix-runner` does not correct the code, do not dispatch either: a pinned test still passes and still pins, and a new one would be written against the wrong behavior. When the code is corrected and the writer then cannot run (an environment signal), the round still counts for the code correction, and the test stays a `kind: test` failure for the next evaluation.
  4. When the dispatched correction returns:
     - Correction applied → the round counts. One report is one round, and a round increments once, **when everything it dispatched has answered**: a code correction; a test correction and its validator's verdict (Step 8); or a code correction, every test entry that waited for it or that its signal added — a pinned test rewritten, a missing one written, a stale one a "test to correct" line names — and each validator's verdict (7.3): there, the increment waits for the last validator. Then **increment `attempt`** in `progress.json` and **re-evaluate**: go back to Step 3. A writer dispatched again after its validator's FAIL is a new round (Step 8.2), on the same report. **A round whose signal comes with a correction applied — committed, or held back by a commit hook (7.3) — always increments**, whatever else the signal carries.
     - **"test to correct: <file> — <title>"** lines on a "correction applied" → `fix-runner` says its correction made that test stale. Do not take it on faith: read the test against the contract. It asserts what the criterion the correction satisfies contradicts → add a `kind: test` entry for it to the report on disk, beside the entries already there (the writer reads the file), its routing fields filled as Step 4 fills them, and run Step 8 for it now, in the same round, as for the pair of 7.3. It asserts what the contract supports → the correction broke correct behavior: do not send the test to a writer. The round counts, and the next pass reports that test's failure as a code failure, classified as Step 4 says.
     - "not resolved — needs an allowlist decision: <why>" → **check every claim; do not take `fix-runner`'s word for it.** A claim holds only when all of these are true:
       - the finding it names is a finding of that gate, and it is not marked `exceptionRefused`;
       - the gate's section accepts an exception for that kind of finding (a section may rule some kinds out entirely);
       - `<why>` names one of the categories the section accepts, and the code matches it.

       When the signal carries **only** claims, every one holds, and no other correction (a test-writer's, say) was applied in this round, **the loop stops**. Record one `exception-decision` item per finding, set **PENDING**, and go to Step 9, with no increment: a human decides next (schema, "Gate exceptions"). When the signal also carries a committed correction, increment and re-evaluate, as above; the claim returns on the next round if the finding is still there. A claim that does not hold turns the whole signal into an ordinary "not resolved", below.
     - "not resolved — <reason>" → still increment `attempt`; if `attempt >= N` set `ABORTED`, else re-evaluate. Do not loop without incrementing.
     - The two writer signals of Step 8 ("environment", and `e2e-test-writer`'s "product diverges") are the exceptions, handled there: no correction was applied, so they do not increment by themselves (a guard the writer adds is judged by its validator, as a new test).

The evaluator **owns** the counter, the limit N, and the ABORTED decision. Correction skills are stateless and never decide when to stop.

### Step 8: Test-correction sub-flow (`kind: test`)

For a test failure, correcting the code is the wrong move — fix the test, then re-confirm it
conforms. Select the suite from `testSuite`/`testFile` ("Suite selection" in the schema):
`unit` → `unit-test-*`, `integration` → `integration-test-*`, `e2e` → `e2e-test-*`. A test file
no declared suite contains, in a repository that reveals none, has no writer: PENDING for a
human.

When a round holds several `kind: test` entries, run the ones that correct an existing test (a
`testFile`) before the ones that write a new one: a writer that adds tests ends by running the
whole suite, and a stale test not yet rewritten leaves that run red.

1. **Fix the test** — dispatch the matching **test-writer** (autonomous), passing the feature
   ID, the `evaluation-report.json` path, `testFile`, and `targetFile` (for `e2e`,
   `targetSurface` instead). With a `testFile` it runs in **correction mode** and fixes only the
   flagged test (smallest footprint). With none it writes what is missing and nothing else:
   `e2e-test-writer` in guard mode, a unit or integration writer in directed writing, for the
   tests the entry's `message` names. It never touches production code. Any writer may instead return **"not resolved — environment: <which>"**, and
   `e2e-test-writer` may also return **"product diverges"**:
   - **"not resolved — product diverges from `<ref>`"** → do not take the writer's word for it.
     If it came with a test the writer wrote or changed, first run the validator on that file
     (step 2) — a test that does not conform is a spent attempt like any other — and on PASS
     come back here instead of resuming. Then re-observe the criterion yourself (Step 5) and
     compare with the contract line it quotes.
     - The product diverges → reclassify the failure as code with the same rule as Step 4
       (`kind: observable-criterion` with the criterion id as `ref` when the test carries a
       criterion tag, `kind: gate` with the e2e gate id otherwise, the test's path and the
       contract line in `location`/`message`), refresh the report, and dispatch `fix-runner`
       **in the same round** — the writer's round applied no correction, so it costs no
       attempt; the `fix-runner` round increments as in Step 7.4. A failure reclassified this way is never sent back to a test-writer in this
       evaluation, and a guard the writer kept red turns green when the fix lands.
     - The product does not diverge → you and the writer disagree — about what the contract
       means, or because the test itself is wrong in a way no static check sees. Record
       **PENDING** for a human with both observations and the contract line; do not re-dispatch
       the writer. **Open a dispute** on that test — a `disputed — <test title> (<path>) —
       <contract line>` entry replacing its title in the coverage table, per the Disputes lifecycle — and name the
       test first in the PENDING note; the next evaluations arbitrate it as in Step 4.
   - **"not resolved — environment: <which>"** (environment red or unreachable, a test profile
     or harness that is missing or not declared, or a stack the writer does not cover) → PENDING
     (environment), as in Step 3. No increment. The exception is **"no <kind> suite covers
     `<testFile>`"** on an entry you routed: select the suite again from the `testFile`
     ("Suite selection") and dispatch that suite's writer in the same round; when no suite
     covers it, PENDING as above.
   - A unit or integration writer's **done** may carry **"no seam: …"**, **"spec mismatch:
     …"** and **"unhandled input: …"** lines. Act on each now as Step 5 acts on the same record in
     a checklist — a correction may leave no checklist behind: a behavior with a `no seam` line is
     never dispatched to a writer again in this evaluation and goes in Findings, a `spec mismatch`
     is compared with the contract when the evaluation resumes, and an `unhandled input` is checked
     as Step 5 says when the evaluation resumes — against a criterion that defines its outcome,
     else it goes in Findings. The validator still confirms the file when the
     writer corrected or wrote a test in it; a test it only removed leaves nothing to confirm.
     The round counts like any other test correction.
2. **Confirm conformance** — for any test the writer returned — corrected, new, or newly proven
   — dispatch the matching **test-validator** on that file (for `e2e`, also pass the
   `contract.md` and the writer's checklist, so the tags are checked against real ids). In a
   round a commit hook held back, also pass the paths the correction's signal lists after
   `changed:`, as `corrected_paths`: those changes are not the writer's. An environment signal skips
   this step: whatever tests it names are unproven — they stay marked `unproven` in the coverage
   table and count as missing coverage on the next evaluation (Step 5), where the writer proves
   them before anything relies on them.
   - Verdict **PASS** (or PASS WITH WARNINGS) → the test now conforms. A guard that came with
     "product diverges" goes back to step 1 from here: no correction was applied yet, and
     nothing is counted. Otherwise commit as step 4 says and go on to the round's next waiting entry.
     After the last one the round ends and counts once (Step 7.4): increment `attempt`, then
     **resume the evaluation where it left off** (re-run Step 3+ / the failing gate) and
     continue.
   - Verdict **FAIL** → the correction did not conform. The round ends here, a spent attempt:
     increment `attempt`; if `attempt >= N` → `ABORTED`; else dispatch the test-writer again with
     the validator's findings — a new round — then re-validate. For a test written in this
     round, first set its path as `testFile` in the report, so the writer corrects that file
     instead of writing another. Entries of the round that were not run yet stay waiting, and
     run in that new round, which counts once, after its last validator answers.
3. When a test was corrected or written, only after the test-validator returns PASS does the
   evaluator continue its own evaluation.
4. **Commit what the validator confirmed.** Writers never commit, and a corrected test left in
   the working tree leaves the committed tree failing its own gate. After a PASS (or PASS WITH
   WARNINGS), commit the test file and the writer's checklist, and nothing else — the first
   case below is the one exception — in a commit of their own: `test(F<ID>): <what was corrected or written>`, or the repository's style when
   its recent commits show one. Stage
   those files by name: never `git add -A`, never skip a hook, never create or switch a branch.
   - **A code correction a commit hook held back** (the uncommitted form of `fix-runner`'s
     signal, Steps 7.3 and 7.4) changes when you commit. Hold every commit of the round until
     each of its test entries is confirmed, then make **one** commit: the correction, with the
     paths its signal lists after `changed:`, and every confirmed test and checklist of the round. Until the
     stale tests are rewritten the hook refuses any commit, whatever it holds, so no entry of
     the round is committed ahead of the others. Use `fix(F<ID>): <error summary>` for it, or the
     repository's style when its recent commits show one. When a validator's FAIL ends the round
     first, all of it stays held into the round that dispatches the writer again. When the
     evaluation ends with it still held (ABORTED), try that one commit all the same — the
     correction and what was confirmed, under the same message: the hook decides, and what it
     refuses stays uncommitted, in Findings. A checklist goes into that commit only when every
     test it records as written or corrected in the round goes with it; one that also records a
     test left out stays uncommitted with that test.
   - **A test that is red on purpose waits** — an e2e guard of a divergence, a growth test red
     on the feature's own code. It is committed once a gate run of this evaluation shows it
     green, after the code correction (Step 9 at the latest); one that stays red is never
     committed.
   - **Never committed:** a test whose validator's verdict is FAIL, a test with an open dispute,
     a test an environment signal left unproven, and a `pre-existing N+1` growth test.
   - **A hook refuses your commit** → do not skip it: leave the files uncommitted.

   Any test or correction still uncommitted when the evaluation ends goes in Findings, with the
   reason.

> The test-writer/validator pair is a **sub-loop inside** the evaluator's main loop. It still
> consumes the single `attempt`/N budget — never iterate the sub-loop without incrementing.
