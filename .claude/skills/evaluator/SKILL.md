---
name: evaluator
description: "Externally evaluates an already-implemented feature against its contract.md (environment, quality gates, coverage manifest, observable criteria, PRD traceability) from a FRESH context that never implemented or corrected it. Every run writes a NEW, immutable evaluation report (Markdown, plus a JSON handoff when something failed) under docs/<feature>/avaliacoes/, records the state (CLEAN/FAIL/PENDING/ABORTED) and the report path in progress.json, commits only those files, and stops. In this project it never dispatches correctors: corrections run in another context and are followed by a new evaluation in a new fresh context."
---

# Evaluator

> **Local adaptation — Catraca project.** Copied from `dayvisonassis/sdd-skills` at commit
> `ab0bc31`. This copy differs from the original in:
> 1. **one new, immutable report per evaluation** (Steps 9–10) — never refreshed, edited or deleted;
> 2. **no correction loop** — the original Steps 7–8 moved to `references/correction-routing.md`,
>    run by the correction session (another context), never by the evaluator;
> 3. **a fresh-context requirement** and recorded metadata (Step 1);
> 4. **cross-feature criteria and PRD traceability are evaluated and can fail** (Step 5);
> 5. **the local database is disposable** (Step 5);
> 6. **the stack is brought up with the project's up command** (Step 3).
>
> `AGENTS.md` at the repository root prevails over this file.

A second, independent layer of validation. After `implement-feature` finishes a feature, the `evaluator` looks at it **from the outside** and confirms — against `contract.md` — whether the delivery conforms. It finds deviations the implementer's self-check missed. It **does not fix code** and, in this project, does not orchestrate corrections either: it evaluates, writes a new report and stops.

> Base docs: `https://github.com/dayvisonassis/sdd-skills/blob/main/docs/Skill_Evaluator.md` (full rationale),
> `https://github.com/dayvisonassis/sdd-skills/blob/main/docs/Contrato_de_Feature.md` (contract structure),
> `https://github.com/dayvisonassis/sdd-skills/blob/main/docs/Como_criar_gates.md` (gates),
> `https://github.com/dayvisonassis/sdd-skills/blob/main/docs/ARQUITETURA_DAS_SKILLS.md` (flow, states, progress.json schema).
> Report schema: `references/evaluation-report-schema.md`.

The evaluator complements automated tests — it does not replace them.

## INPUT

Free-form. The skill needs:

- **The target feature** (ID/name) — explicit and required. Abort if absent or ambiguous (list candidates).
- Auto-discovers: `progress.json` (root of `docs/`) and the feature's `contract.md` (in `docs/<feature-id>-<kebab>/`).
- Optional free-form overrides at the end — e.g. "no screenshots", "gates only", "max 5 attempts" (overrides `maxFixAttempts` for this run), "no exception: <finding>" (a human refused the gate exception `fix-runner` asked for; see the schema, "Gate exceptions").

If the feature has no `contract.md`, abort: "No contract.md for F<ID> — generate it with `spec-writer` first."

## OUTPUT

- **One new evaluation report per run** — `docs/<feature-id>-<kebab>/avaliacoes/<stamp>.md`, where
  `<stamp>` is `<UTC date>T<HHMM>Z-<short sha of the evaluated commit>` (e.g.
  `2026-12-05T1432Z-3f9c2ab`). Format in Step 9. It records the date, the evaluated commit, the
  tool and model, the context it ran in, and a verdict with evidence for **every** contract item.
  **It is never edited, renamed or deleted after its commit** — not by this skill, not by any
  other run. A later evaluation writes a new file.
- **JSON handoff** — when the state is FAIL, PENDING or ABORTED, `avaliacoes/<stamp>.json` beside
  the report, in the schema of `references/evaluation-report-schema.md`: what the correction
  session hands to `fix-runner` or to a test-writer. Immutable like the report.
- **Evidence files** — screenshots and long outputs under `avaliacoes/<stamp>/`, referenced from
  the report.
- **State in `progress.json`** — `state`, `status`, `attempt`, `lastEvaluationReport` (the path of
  the new report, never cleared), `lastEvaluatedCommit`, `updatedAt` (Step 10).
- **One commit** holding only the files above (Step 10).
- **Coverage-table dispute entries** — when the project has an e2e suite, the only thing the
  evaluator writes in the writer's checklist: it opens a `disputed` entry when it disagrees with
  the writer, closes one that became moot and removes one that went stale (Disputes lifecycle,
  `../e2e-test-writer/references/e2e-rules.md`). They go in the Step 10 commit.
- **Summary in chat.**
- The evaluator does **not** edit code, tests, contracts, specs or plans, and does **not**
  dispatch `fix-runner`, test-writers or test-validators. Corrections happen in another context
  (`AGENTS.md`, "Protocolo de correção"; routing detail in `references/correction-routing.md`),
  and the feature is then evaluated again by a new fresh context.

---

## EXECUTION STEPS

### Step 1: Resolve Input

- Resolve the target feature (ID/name). Abort if absent or ambiguous, listing candidates.
- Locate `progress.json` (root of `docs/`) and the feature's `contract.md`. If `contract.md` is missing → abort ("generate the contract first with `spec-writer`"). If `progress.json` is missing, create it with `config.maxFixAttempts` default 3.
- Parse any overrides (e.g. `max N attempts`, `gates only`, `no screenshots`, `no exception: <finding>`) and record them for the report. A `no exception` override sets `exceptionRefused` on the matching failure in every report this run writes.
- **Confirm you are a fresh context.** This evaluation must run in a new session or in a new
  subagent with an empty context, that did not plan, implement or correct the code or tests of
  this feature. If this conversation wrote or corrected them, stop: "Evaluation must run in a
  fresh context — start a new session or dispatch a new subagent." Record in the report how you
  were started (new session or new subagent, and by whom).
- **Record the evaluation's metadata now:** the UTC date and time; the evaluated commit
  (`git rev-parse HEAD`) and branch (`git branch --show-current`); the tool and its version (for
  Claude Code, `claude --version`); and the exact model id your system information states —
  never guess it. Read `lastEvaluationReport` in `progress.json`: the new report cites it as the
  previous evaluation.
- **The evaluated commit must be exactly what you evaluate.** When `git status --porcelain` shows
  changes to tracked files, stop without writing a report and say so: uncommitted code is not
  part of any commit a report can attest.

### Step 2: Load Context

- Read `contract.md`: Environment Contract, Quality Gates (with `id`s), Coverage Manifest, Surfaces & Behaviors, Observable Criteria (with `id`s), Test-suite hint, PRD Traceability.
- Read `progress.json`: this feature's `state`, `attempt`, and `config.maxFixAttempts` (N).
- The contract is the **single source of acceptance criteria**. Do NOT invent criteria outside it.

### Step 3: Verify Environment Contract

- **Bring the stack up first.** When the product is not running, start it with the project's up
  command (`AGENTS.md`, "Comandos") — the documented way to get the environment, and part of what
  is evaluated. The environment is "not met" only when that command fails or a prerequisite it does
  not cover is missing. When another worktree's stack holds the ports, follow `AGENTS.md` (one
  stack at a time, or ports per worktree) instead of stopping a stack you did not start.
- Check each environment prerequisite (runtime up, services reachable, tools available — e.g. dev server serving `/`, Playwright CLI present).
- If the environment is **not** satisfied → do NOT proceed to evaluation and write nothing — no report, no change to `progress.json` (an uncommitted change there would block the next evaluation's Step 1). Explain that this is an **environment** problem (not an implementation failure), name the prerequisite, and stop. Environment-invalid ≠ implementation-wrong.

### Step 4: Run Quality Gates

- Execute each gate declared in the contract (typecheck, lint, build, tests, arch...). Use the exact commands from the contract.
- Any gate failing is a contract violation. Collect the command + log as evidence.
- **Classify each failure by cause** (the correction session routes by it — `references/correction-routing.md`. Wherever Steps 4–5 say a failure is "routed" or "dispatched", read: classified in the JSON handoff for the correction session — the evaluator dispatches nothing):
  - The failure is a **code failure** (`kind: gate` or `observable-criterion`) when production code is wrong — a type error, lint/build/arch violation, or a missing observable behavior.
  - The failure is a **test failure** (`kind: test`) when the test itself is broken/non-conforming — e.g. the `tests` gate fails and the cause is the test file (a double of the wrong shape or in the wrong place, a pattern the rules forbid, a test that no longer matches correct behavior), not the production code. For a `kind: test` failure, fill the routing fields (`testSuite`, `testFile`, `targetFile`) per `references/evaluation-report-schema.md`.
  - When ambiguous (a failing test that might reflect a real code bug), prefer `kind: gate`/`observable-criterion` and let `fix-runner` handle the code; only route to a test-writer when the test is clearly the thing that is wrong.
  - **A browser-gate failure (e2e or visual) has a third possible cause — the environment — and it is checked first.** A `429`, every case failing on the sign-in screen, the app not answering, or a dev server serving a stale bundle (its last build failed — read the dev server's log) is **PENDING (environment)**: neither `kind: test` nor `kind: gate`, no corrector is dispatched, and the evaluation stops as in Step 3. Only after the environment is ruled out classify the failure as test or code. For `kind: test` in an e2e file, also fill `targetSurface`.
  - **A red e2e test is not automatically a product failure.** With the environment ruled out, re-observe the behavior yourself (Step 5) against the contract line before classifying. A test with a `disputed` entry in the coverage table (matched by title **and** path) follows the **Disputes** lifecycle of `../e2e-test-writer/references/e2e-rules.md`: diverges → code failure as below; matches → PENDING for a human with both readings, never routed. The same lifecycle, applied here — from a run that included that test, made here when the gate's run did not — closes a disputed test that passed (moot, back as `unproven`), closes one whose contract line was changed, parks a skipped one as PENDING and removes the entry of one that no longer exists (stale). For any other red e2e test: the product diverges from the line → code failure: `kind: observable-criterion` with the criterion id as `ref` when the failing test carries a criterion tag, `kind: gate` with the e2e gate id otherwise — and put the failing test's path and the contract line in `location`/`message`, since a gate id alone tells `fix-runner` nothing. The product matches the line → the test is wrong: `kind: test`, with the contract line and your observation in `message`.
  - **A failing assertion of the visual suite that is itself wrong** (e.g. it measures mid-animation) belongs to no test-writer: record it as PENDING for a human, never as `kind: test` and never to `fix-runner` (see the schema).
  - **A gate exception is a human decision, even when its gate passes.** Treat each kind as the table in `references/evaluation-report-schema.md` ("Gate exceptions") says; that table is the one definition. In short:
    - every allowlist entry awaiting approval is an `exception-approval` item, whatever feature it names: the ones the gate's output lists, and the ones in the branch's diff of the allowlist file without the approval (read the file even when the contract does not declare that gate) (the gate's section in `GATES.md` says how the gate prints them);
    - every other gate exception in the branch's diff against the base goes at the top of Findings.

    Do not judge an exception acceptable yourself, and never route it to a corrector.
  - **A red query-growth test whose every repeated statement is a per-item query with an approved allowlist entry** is a test to adjust, not code to fix: `kind: test`, so the writer records the `per-item query allowlisted` outcome of `../integration-test-writer/references/integration-rules.md`.
- (If `gates only` override is set, skip Step 5 and go to Step 6 with just gate results — except that a red e2e test, which cannot be classified without re-observing it, is then PENDING, never sent to `fix-runner` by default.)

### Step 5: Validate Surfaces & Observable Criteria

- For each surface in the Coverage Manifest, start from its declared initial state and exercise the concrete behaviors (e.g. navigate the route via Playwright CLI, capturing screenshots).
- **Exercising a write flow acts on records you create, never on the seed's records.** In this project the local database is disposable (`AGENTS.md`, data policy): create your own events, accounts and purchases through the product (UI or API) and do not remove them afterwards — there is no need, and the product has no delete route. Never change the seed accounts (credentials, roles), and never edit, publish or cancel an event this evaluation did not create.
- For each Observable Criterion, collect verifiable evidence (e.g. CTA present, login in top nav, redirect behavior, visual identity). A criterion with no observable evidence is a failure (`kind: observable-criterion`, `ref: <crit-id>`). One cause that violates several criteria is one entry per criterion.
- **When the project has an e2e suite (`GATES.md` lists an e2e gate proven green)**, the e2e tests tagged with a criterion's id are part of its evidence. Get them from **one run per feature**, not one per criterion — every run costs the harness its logins against the auth rate limit. Reuse the run of Step 4 — the e2e gate's, or the feature run made there for a dispute — when it ran the feature's tests and its output can be mapped by tag; otherwise run once with the e2e config from `GATES.md` and `--grep "@<feature-id>(?![\w-])" --reporter=json`, and map the results by tag. Criterion ids repeat across features and `@F08` is a prefix of `@F08-v2`, so always pair the **anchored** feature tag with the criterion. The tests complement the screenshots, never replace the observation.
- **When the project has an e2e suite, missing e2e coverage is a failure — per row, not per surface.** Every row the contract's `Test-suite hint` maps to `e2e` must carry one outcome of the closed list in `../e2e-test-writer/references/e2e-rules.md` ("Coverage outcomes") in the writer's coverage table (`docs/<feature-id>-<kebab>/e2e-test.md`): test titles that exist, carry the feature and surface tags and are **not** marked `unproven`, or a `not e2e-testable` reason worded as that list words it. Check an accepted reason against the product before trusting it (a "no removal path" where a delete route exists is not one); an accepted reason makes that row yours to check by hand, like a `runtime-only` row, and it goes in Findings (the contract expected automation). "No removal path — harness lacks `<fixture>`" is an environment gap: PENDING, naming the fixture. `disputed` entries are arbitrated, closed or removed in Step 4, per the Disputes lifecycle; a row holding only open `disputed` entries awaits arbitration and is not missing coverage; the row's other tests still count. A row the writer marks `out of e2e scope — <suite>` (a computed value, say) is a mistake of the contract's mapping: record it as PENDING for a human, with the suite it belongs to — never route it back to the writer. A row with none of the outcomes above — including one marked `unproven` or carrying any other reason → `kind: test`, `testSuite: e2e`, `ref` = the e2e gate id, `targetSurface` = its surface, the behavior in `message`, no `testFile` — routed to `e2e-test-writer`, which runs in guard mode — whatever the stack: the writer is generic and reads the harness from `GATES.md`. When `GATES.md` does not declare what the writer needs (its e2e section names no profiles, and the harness reveals none), record it as PENDING for a human instead — routing it would only burn attempts.
- **When the project's gate documentation describes a query-growth (N+1) check**, every row the contract's `Test-suite hint` marks `integration — query growth` must have, in the query-growth table of the integration writer's checklist (`docs/<feature-id>-<kebab>/integration-test.md`), a growth test title or one outcome of the closed list in `../integration-test-writer/references/integration-rules.md` ("Query growth — Scope and outcomes"). Check each row like an e2e reason, not by its presence:
  - a growth test title must exist in the suite and have **run** in this evaluation, green. A red one is a code failure, as in Step 4. The integration gate selects suites by name, so when its run did not include that suite, run the test by title once;
  - a `not measurable` outcome must hold against the code;
  - a `pre-existing N+1` outcome holds only when **neither** the loop **nor** the call that repeats is in the branch's diff against the base. Check both locations the outcome names. A loop the feature wrote around a legacy helper is the feature's N+1.

  A missing, unrun or false one → `kind: test`, `testSuite: integration`, `ref` = the integration gate id, `targetFile` = the endpoint's handler, the endpoint and what is wrong in `message`, routed to `integration-test-writer` and confirmed by its validator (Step 8). A `pre-existing N+1` outcome that holds goes in Findings, for the legacy migration.
- **When the contract's `Test-suite hint` maps a surface to `unit` or `integration`, check its contract coverage** — `references/evaluation-report-schema.md`, "Contract coverage", the one definition. Read the feature's tests of that suite and the writer's checklist, criterion by criterion and value by value. Missing coverage is a failure whether or not the criterion holds when you exercise it: your exercise is evidence, and the contract expected a test. It is a `kind: test` entry with no `testFile`, routed to the matching writer and confirmed by its validator (Step 8). When the same report holds a code failure for that criterion, the entry waits for the correction, as the pair of Step 7.3 does: the test is written against the corrected code, in the same round. A value that a test of that source asserts with another outcome is not missing coverage: when the code is what is wrong, list that test with the code failure exactly as the `spec mismatch` bullet below does, whether or not a note records it. A test written for another source is not yours to look for here: when the correction turns one stale, `fix-runner` names it (Step 7.4).
- **When the feature's folder holds a unit or integration checklist** (`unit-test.md`, `integration-test.md`), read what its writer left there for whoever evaluates. The writer's signal carried the same lines to whoever dispatched it; the checklist is where they stay.
  - A row whose outcome is `not unit-testable — no seam: <dependency>`: that behavior has no unit test, and no writer can give it one without a change to production code — never route it to a writer. The criterion it serves is yours to evidence by exercising the behavior, like any criterion no test covers — on records you create and remove, through the helpers the project's `GATES.md` declares when it has them, and removing whatever the exercise itself created, a database file included; when nothing lets you exercise it, the criterion is PENDING, like a runtime that cannot be exercised — and the row goes in Findings: the contract expected a test, and opening the seam is a design decision. The Finding itself does not change the state.
  - A note `spec mismatch: <behavior> — spec: <x>; code: <y>`: the test the checklist lists for that behavior asserts what the code does, so it is **never evidence** for a criterion. Do not take the note on faith either: compare the code with the contract yourself, at the value the note names and for every criterion that value reaches — one `observable-criterion` entry per criterion violated, even from one cause. Where the code satisfies the criterion, the note is stale — its writer removes it when it rewrites the test, never you — and the test is evidence again. A criterion the code violates is one cause with two entries in the report: `kind: observable-criterion`, `ref` = that criterion, for the code — its `message` names the test that pins the old behavior, which is not `fix-runner`'s to touch; and `kind: test` for that test (`testSuite`, `testFile`, `targetFile`, `ref` = the gate that runs it), its `message` saying what it asserts, what the criterion says, and that it is to be rewritten to the contract once the code is corrected. Step 7.3 dispatches them in that order, in one round. No criterion covers it → Findings, for a human: when spec and behavior disagree outside the contract, which one is wrong is a product decision. It is not a failure and not a PENDING item: the contract is the only source of criteria, and the state does not change.
  - A note `unhandled input: <input> — <what answers>`: the code answers that input by accident, and nothing defines what it should answer. Where a contract criterion does define that input's outcome, it is not unhandled: check the criterion against the code like any other, and when the test that criterion needs is missing coverage, name the note in that entry's `message`: the writer removes it when it writes the test — never you. Otherwise → Findings, for a human: what a product answers to an input nothing defines is a product decision. It is not a failure and not a PENDING item, and the state does not change.
- **PRD traceability is an item of its own.** Read the contract's `PRD Traceability` table. Every
  PRD Section 9 criterion of this feature, and every Cross-Feature Integration criterion the table
  maps to this contract, must have a row that points to at least one contract item, and the row's
  verdict is the verdict of those items. A row with no item, or a PRD criterion of this feature
  missing from the table, is a failure of `kind: contract` (the contract, not the code, is wrong):
  the correction session regenerates the contract with `spec-writer`.
- **Cross-feature criteria are evaluated like any other criterion — end to end, on the evaluated
  commit.** That commit contains the features this one consumes (earlier waves are merged before a
  wave starts). Exercise the whole chain the criterion describes (e.g. a purchase made through the
  partner API shows in this feature's dashboard). A failure is a failure even when its cause lies
  in another feature's code: report it with the feature that likely owns the fix in `message`.
  Never downgrade it to a Finding.

### Step 6: Decide State

Determine the feature's state strictly from contract adherence — never from "looks ok". Every
contract item gets one verdict: **APROVADO**, **REPROVADO** or **PENDENTE**.

- **CLEAN** — every item APROVADO: environment met, all gates pass, all observable criteria met,
  every traceability row covered and approved, contract coverage complete where the hint asks for
  it, `pending[]` empty.
- **FAIL** — at least one correctable failure (`gate`, `test`, `observable-criterion`, `contract`).
  Increment `attempt` in `progress.json`. When the incremented `attempt` reaches `maxFixAttempts`
  (N), the state is **ABORTED** instead: a human decides what comes next.
- **PENDING** — no correctable failure, and something the evaluator cannot decide or test by itself
  (a human decision, an environment it cannot bring up), including any `pending[]` item.

List exactly which items failed, then go to Step 9 — on every outcome.

### Steps 7–8: Correction loop — not run by the evaluator

In this project the evaluator never corrects and never dispatches a corrector. The original
correction loop and test-correction sub-flow live in `references/correction-routing.md`, where the
**correction session** (another context) runs them from this evaluation's JSON handoff. References
to "Step 7" or "Step 8" in Steps 4–5 point there. After the corrections, a **new** fresh-context
evaluation evaluates the feature again and writes a new report.

### Step 9: Write the Evaluation Report (a new file, every run)

Create `docs/<feature-id>-<kebab>/avaliacoes/<stamp>.md` — a **new** file. Never reuse, overwrite or
edit an existing report, even one from a minute ago. Write it in Portuguese (pt-BR) with this
structure:

````markdown
# Avaliação — F<ID> <nome da feature>

| Campo | Valor |
|---|---|
| Data (UTC) | 2026-12-05T14:32:10Z |
| Commit avaliado | `<sha completo>` (branch `<branch>`) |
| Ferramenta | <ex.: Claude Code 2.x.y> |
| Modelo | <id exato do modelo> |
| Contexto do avaliador | <sessão nova \| subagente novo de contexto vazio>, iniciado por <quem>; não implementou nem corrigiu esta feature |
| Contrato | `docs/<feature>/contract.md` no commit avaliado |
| Avaliação anterior | `<caminho do relatório anterior>` ou "nenhuma" |
| Resultado | CLEAN / FAIL / PENDING / ABORTED — <n> de <total> itens aprovados |

## Ambiente
| Item do contrato | Veredito | Evidência |
|---|---|---|

## Gates
| Gate | Comando | Veredito | Evidência |
|---|---|---|---|

## Critérios observáveis
| Critério | Veredito | Evidência |
|---|---|---|

## Rastreabilidade PRD → contrato
| Critério do PRD | Itens do contrato | Veredito |
|---|---|---|

## Achados
<o que não muda o estado; "nenhum" quando vazio>

## Falhas para correção
<"nenhuma" no CLEAN; senão, uma linha por falha (kind, ref, mensagem) e o caminho do JSON>
````

Rules for the content:
- **Every contract item appears once, with a verdict** — not only the failures. A criterion that
  names several values (four check-in messages, six dashboard numbers) shows each value.
- **Evidence is concrete and reproducible.** A command and an excerpt of its real output, exit code
  included, in a fenced block. For HTTP, the request (method, path, relevant headers — the partner
  key masked to its first 4 characters — and body) and the response (status and body). For UI, the
  steps and a screenshot path under `avaliacoes/<stamp>/`. Long outputs go to a file there, with
  the decisive excerpt in the report. "OK" or "works" is never evidence.
- When the state is FAIL, PENDING or ABORTED, also write `avaliacoes/<stamp>.json` in the schema of
  `references/evaluation-report-schema.md`, with `report` pointing to the `.md`.
- Both files are final once committed. A mistake in a committed report is corrected by a new
  evaluation, never by editing it.

### Step 10: Persist State & Commit

- Update the feature's entry in `progress.json` — merge: preserve `config` and the other features:
  - `state`: CLEAN | FAIL | PENDING | ABORTED;
  - `status`: `concluída` for CLEAN, `em correção` for FAIL, `bloqueada — decisão humana` for
    PENDING and ABORTED;
  - `attempt`; `lastEvaluationReport` — the path of the report just written, on every outcome,
    never cleared; `lastEvaluatedCommit`; `updatedAt`.
- **Commit** — one commit holding only the new report, its JSON and its evidence folder (when
  written), any dispute entry of this run and `progress.json`, staged by name:
  `chore(F<ID>): avaliação — <STATE> (<stamp>)`. Never `git add -A`, never skip a hook, never create
  or switch a branch, never amend or rebase a commit that holds a report. A hook that refuses the
  commit: leave the files uncommitted and say so — the report does not count until committed.
- An evaluation whose first pass stopped on the environment, before anything was evaluated, writes
  no report and commits nothing.
- Output the summary to chat:

```
Feature F<ID> — <name>
State: CLEAN | FAIL | PENDING | ABORTED   (attempt <attempt> / <maxFixAttempts>)
Report: docs/<feature>/avaliacoes/<stamp>.md   (commit <hash>)
Evaluated commit: <sha> on <branch>

Failed items:
✗ <id> — <what was missing>
Pending items:
— <id> — <what a human must decide>

Next:
- CLEAN → feature done
- FAIL → correction session routes <stamp>.json (AGENTS.md, "Protocolo de correção"); then a NEW fresh evaluation
- PENDING / ABORTED → needs a human: <what>
```

---

## RULES

**Always:**
- Run in a fresh context that did not plan, implement or correct this feature (Step 1).
- Treat `contract.md` as the single source of acceptance criteria.
- Bring the stack up with the project's up command; stop as PENDING (environment) only when it cannot be brought up.
- Run the contract's Quality Gates as objective checks before/with functional inspection.
- Give every contract item a verdict with concrete, reproducible evidence.
- Evaluate cross-feature criteria end to end; their failure is a failure even when another feature causes it.
- Write a new report file on every run, and commit it with `progress.json` (Steps 9–10).
- Classify each failure by kind in the JSON handoff, so the correction session can route it.
- Rule out the environment before classifying a browser-gate failure as test or code.
- Get e2e evidence from one run per feature, never one per criterion.
- Treat every gate exception as the schema's "Gate exceptions" table says, never as fixed, failed or acceptable by your own judgement.

**Never:**
- Edit, rename or delete a committed report — yours or any other — or amend, rebase or squash a commit that holds one.
- Alter production code, tests, contracts, specs or plans.
- Dispatch `fix-runner`, a test-writer or a test-validator, or run a correction loop.
- Evaluate a feature whose code or tests this context wrote or corrected.
- Approve based on visual perception without running the objective gates.
- Evaluate a feature without a `contract.md`, or invent criteria not present in it.
- Write `PENDING_EVALUATION` into `progress.json` — that is the implementer's pre-state.
- Confuse an environment failure (PENDING) with an implementation failure (FAIL).
- Use `git add -A`; skip a hook; create or switch a branch.

---

## Edge Cases

**No contract.md for the feature**: abort and direct the user to `spec-writer`.

**progress.json missing**: create it with `config.maxFixAttempts` = 3 (or the N that `AGENTS.md` sets) and this feature's entry.

**Environment Contract not met after the up command**: PENDING, clearly labeled as environment; no report, no commit.

**Gate command not runnable in this environment** (e.g. missing toolchain): that gate is PENDENTE (environment), not REPROVADO; say so in the report.

**Browser-gate run (e2e or visual) red for a harness reason** (login rate limit `429`, sign-in screen on every case, stale bundle, app down): PENDING (environment). Do not re-run it in a loop to "see if it passes".

**`attempt` reaches maxFixAttempts on a FAIL**: state = ABORTED; the report and its JSON stay for the human.

**Tracked files with uncommitted changes**: stop without a report (Step 1).

**After a human decided an `exception-decision`**: an added and approved entry makes the gate green on the next evaluation. A refusal comes back as the override `no exception: <finding>`, and that failure is then marked `exceptionRefused` in the JSON handoff.

**Overrides that skip items** (`gates only`, `no screenshots`): allowed, but the skipped items are PENDENTE in the report, and the run cannot end CLEAN.

**Override `max N attempts`**: use N for `maxFixAttempts` this run (and persist it to `config` if the user intends it to stick).

**Observable criterion is runtime-only and the runtime can't be exercised**: PENDENTE for that criterion (human/environment), not REPROVADO.

**Feature already CLEAN in progress.json**: re-running is allowed. It writes a new report; the previous reports stay untouched.

**Commit-message style**: use the form of Step 10.
