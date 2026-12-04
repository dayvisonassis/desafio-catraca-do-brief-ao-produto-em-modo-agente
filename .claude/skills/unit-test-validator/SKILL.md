---
name: unit-test-validator
description: "Use when a unit test file or folder of any project must be audited for conformance before it is trusted — dispatched by the evaluator or qa-preflight after a unit-test-writer correction or new test, or run directly by a user. Generic — reads the suites, the runner and the project's own rules from the test profile in the project's GATES.md. Read-only — never writes, fixes or runs tests."
---

# Unit Test Validator

Audit **unit test files** to ensure they comply with every rule the `unit-test-writer` enforces.
**Read-only:** produce a compliance report; never modify test or production files, never execute
tests (static analysis only).

> The full rule set is in **`../unit-test-writer/references/unit-rules.md`** — validate against
> it. Build its **project profile** from the project's `GATES.md` first: it says which suites,
> runner and language the rules apply to here, and names the project's own rules file, which is
> audited too.
> **The suite's language file,** `../unit-test-writer/references/languages/<language>.md`, is
> part of the rules: resolve the language as `unit-rules.md` ("Language") says, and read that one
> file.

**Scope:** the unit suites the project profile names. Out of scope, reported as such: a file of
an integration, e2e or visual suite.

## INPUT

- `test_file_path` (required) — test file or directory.
- `checklist_file_path` (optional) — the checklist, for coverage cross-reference; when absent, look for it next to the test file (its extension replaced by `.unit-test.md`) and in each `docs/<feature-id>-<kebab>/` folder whose checklist names the test file; when none is found, report checklist alignment as not verified.
- `target_file` (optional) — the source under test, to verify coverage completeness; when absent, the source the test file loads the unit from.
- `language` (optional) — the suite's language; when given, it wins over what the profile and the repository say.
- `corrected_paths` (optional) — paths a correction of production code changed beside the tests, still uncommitted — the `evaluator` passes them in a round a commit hook held back: their changes are not the writer's, and F1 is read on the rest of the diff.
- `severity_filter` (optional) — `critical` | `major` | `minor` (default: all).

## OUTPUT

A **compliance report** (English): the project profile it applied (a few lines), summary counts,
overall verdict — `PASS` = 0 critical and 0 major (minors are listed, not counted against it);
`PASS WITH WARNINGS` = 0 critical and ≥1 major; `FAIL` = ≥1 critical — each violation
(`[SEVERITY] Rule-ID`, location, description, expected, found, fix), the rules not verified or not applicable with the cause
of each, coverage analysis, and positive findings. The report's last line repeats the verdict, as
`Verdict: <PASS | PASS WITH WARNINGS | FAIL>` — for a directory the folder's, and the only line
that starts so: the profile is given once, and each file's report carries its counts and its own
verdict, written `File verdict: …`. When dispatched,
the **verdict** is the signal the caller consumes.

**The report's parts, in this order:** the profile lines, and for a folder the files read as
context and not audited; then, for each file, its counts, the violations, the rules not
verified, not applicable or counted under another finding, the coverage analysis, the positive
findings and its `File verdict:`; for a folder, the summary; last, `Verdict:`.

**Directory input:** one report per test file — a file the profile's naming, or the runner's
collection pattern, matches; where the language keeps unit tests inside the source file, a
source file that holds a test module, audited in that module. A checklist, a package marker, a helper, a shared setup file or a
source file with no test in the folder is read as context and listed as not audited — the suite's
harness the profile names is a shared setup file, whether or not the pattern matches it; a file the pattern
matches that holds no test but holds what other test files use (the suite's setup, a helper, an
exported name) is a shared setup file; one that holds nothing is the empty test file of Edge
Cases — and a breach found in a shared setup file is
reported once, in a block of its own, and counted once in the folder's sum; and a source of the suite that has no
test file is not looked for. Then a summary: a row per file with its counts and verdict, and the
folder's verdict, derived from the summed counts. Several places breaking the same rule
in one file are one finding with every location listed.

---

## EXECUTION STEPS (3 Phases)

### Phase 1 — Structural Analysis
Build the project profile from `GATES.md` (and the repository, for its fallbacks), and read the
project's rules file when it names one. Resolve the suite's language and read its language file;
when the language has none, say so and go on with the generic rules. When the checklist sits in
a feature's folder, read that folder's `spec.md` and `contract.md`: they are the spec the rules
refer to. With no feature folder, or neither file in it, say that expected values were checked
against the source and the checklist alone — the source alone, when there is no checklist. Inventory the groups,
tests, hooks and helpers. Map
checklist ↔ tests (if provided) and the source's public behaviors ↔ tests. Note every import, every double, **where each double is put in place relative to the
point the unit binds to the real thing**, and every cleanup point. Note the file's path (which suite) and its language.

### Phase 2 — Rule-by-Rule Validation
Check EVERY rule from `../unit-test-writer/references/unit-rules.md`:
- **Isolation** [CRITICAL] — I1 the real unit is exercised, never a copy or a stand-in declared in the test; I2 nothing real crosses the system boundary (database, network, filesystem, queue, cache, clock, randomness, hardware); I3 each double, and each global the unit reads while it loads, is in place before the unit binds to it — before the unit loads, where dependencies are resolved at load time (a double passed as an argument is in place when the unit is built); I4 a fresh double per test, and a fresh answer per call where an answer can be consumed only once.
- **Forbidden Practices** [CRITICAL] — F1 production code created or changed; F2 real I/O; F3 a focused or skipped test, or a test with no assertion; F5 mutable state shared between tests; F6 another test framework's API.
- **Speed** [CRITICAL] — P1 a raised timeout, a real timer or a sleep in a test, whatever it was meant for; a double that can never answer (I6).
- **Test language** [CRITICAL] — S3 names, comments and identifiers in the profile's test language.
- **Project rules** [as the project's file grades them; CRITICAL when it does not say] — every rule of the project's rules file, cited by its heading. With no rules file there is no such category: the conventions of existing tests are context for the other rules, never findings of their own.
- **Structure** [MAJOR] — S1 the file sits where the suite's tests live, named as the profile says; S2 the suite's language and its idiom, as the language file states it; S4 arrange-act-assert, one behavior per test; S5 no dependence on another test or on order.
- **Assertions** [MAJOR] — V1 behavior rather than implementation; V3 the clock and randomness controlled; V4 asynchronous and concurrent work waited to its end; V5 no expected value recomputed the way the unit computes it — the same formula, the same helper, or the unit's own output fed back; V6 no assertion that a wrong value also satisfies — a prefix, an order comparison, a check of type, presence or length — where the test's name states a value.
- **Coverage** [MAJOR] — V2 success, each error path and the boundaries of every public behavior; checklist alignment — every test has a row, every row a test or an I8 outcome, and a row's expected result is what its test asserts: a mismatch is cited as V2, and a note the rules ask for that the checklist lacks — a `spec mismatch:` line apart, below — goes in the coverage analysis, uncounted. A test that asserts what the code does against the spec conforms when the checklist carries its `spec mismatch:` line, which the coverage analysis repeats; without the line it is a V2 finding. A behavior the checklist records as `not unit-testable — no seam` (I8) is not missing when the claim holds: check it against the target and the language file's definition of a seam. Where the dependency does have a seam, the behavior is missing — a V2 finding that names I8. A behavior behind a dependency with no seam that the checklist gives no row goes in the coverage analysis, uncounted.
- **Cleanup** [MAJOR] — C1 doubles reset, timers restored, listeners removed, framework fixtures destroyed, globals put back.
- **Doubles** [MINOR] — I5 a framework container started where passing doubles directly would isolate the unit; I6 a double whose shape differs from the real collaborator's without hanging the test; I7 a collaborator that is deterministic logic of the same codebase, with no I/O, replaced by a double.
- **Language anti-patterns** [as the language file grades each] — every anti-pattern of the suite's language file, cited by its id. With no language file there is no such category.
- **Scope** [MINOR] — F4 third-party code or an accessor with no logic under test.
- **Naming** [MINOR] — N1 the group is the unit, and each test says what the unit does and, except for the unit's ordinary success, under which condition.

**Overlaps, counted once — the highest severity wins:** real I/O is one I2 finding (F2 is the
same breach); a real clock or real randomness is one I2 finding (V3 is the same breach); a sleep,
a real timer or a raised timeout is one P1 finding (V3 and V4 are the same breach); a test that
reads what another left behind is one F5 finding (S5 is the same breach); a test that never
exercises the real unit is one I1 finding (the V1 and V2 gaps that follow from it are the same breach);
a double shared between tests is one F5 finding (I4, S5 and C1 are the same breach), and so is a process-wide global the language file counts as shared state (F5) that a test changes and does not put back; a test that reaches a boundary dependency with no seam is the I2 finding, and the I8 outcome its row should carry is part of that finding's fix, not a V2 gap as well; a behavior
whose only test is skipped or asserts nothing is the F3 finding, and one whose only assertion is a V5 tautology is the V5 finding — neither is a V2 gap as well; a field copied from the unit's output only to leave it out of a whole-value comparison is not V5: that field is unasserted, a V2 gap where it needs a test; a double
I7 rejects is one I7 finding (its shape, I6, is not reported); an expected error that any
failure satisfies is one V2 finding, in the language file's form (V6 is the same breach).
A language anti-pattern that is the form a generic rule's breach takes is one finding, citing
both ids; two anti-patterns that are forms of the same rule are one finding of that rule, citing
every id. Several places breaking the same rule in one file are one finding with every location
listed. A project rule broken by the same line is a finding of its own, cited by its heading. A file has at most one finding per rule id: the boundaries, the missing behaviors and the anti-patterns of that rule are its locations, and a line that breaks two rules is a location of each. A checklist row its test does not meet because of a breach already reported is that finding, not V2 as well. The body of a skipped test is read like any other, and what it breaks is listed under each rule as a location.

**What is not audited, and what has no subject:** the execution rules (E1–E4) are the writer's, and so is the checklist's Execution part;
the validator runs nothing — no test and no project code; read-only `git` commands (status,
log, show, diff, ls-files) and listing files are allowed. **F1** is checked against the commit or diff that adds the tests — for each
test file, the commit that added it, any later one that touched it, and the uncommitted diff of
the working tree; documentation, a checklist and test files of any suite carried along are not production code. A
commit that adds production code along with them — a root commit that adds the whole repository,
say — proves nothing either way: report F1 as not verified, never as a violation. With no commit
and no diff, it is not verified too. A path the dispatch names in `corrected_paths` holds a correction that is not the writer's: leave its changes out and read F1 on the rest — except in a source file that holds a test module, whose lines outside the module are read one by one as below, the correction's being the code's own change. Where the language keeps unit tests inside the source
file, the source file counts here as a test file, and F1 is checked on the commits and the diff
that changed its test module: one that changes no other production file is read line by line. A
change confined to the test module is test code. A changed line outside it is an F1 violation
when it serves the tests — one of the forms the language file's F1 names, used by nothing
but tests — this module's, or another suite's, found by searching the repository; any other changed line is the code's own change — a feature's code, or
a correction that `fix-runner` committed or that a commit hook held back beside the writer's
rewrite — and proves nothing either way, as above. One that also changes another production
file proves nothing, as above. A rule with nothing to apply to — no double exists, so I3 to I6 have no
subject; the unit takes its collaborators as arguments and reads nothing while it loads, so I3
has none — is reported as not applicable, with the cause.

Do not skip rules after finding criticals. State which were skipped and why.

### Phase 3 — Compliance Report
Emit the full report per OUTPUT. Verdict is derived strictly from the counts.

---

## RULES

**Always:**
- Build the project profile from `GATES.md`, then validate against `../unit-test-writer/references/unit-rules.md`, the suite's language file and the project's own rules file; check every rule.
- Give exact line/block locations and a concrete fix per violation; report positives. Output in English.
- Derive the verdict strictly from severity counts.

**Never:**
- Modify any test or production file (read-only). Execute the tests. Mark PASS with any CRITICAL. Produce partial reports.
- Judge a project by another project's locations, runner or mocking rules.

---

## Edge Cases

- **Empty test file:** CRITICAL. **A test with no assertion:** CRITICAL (F3).
- **Tests pass but break a rule:** still flag — a passing test that imports a copy of the unit proves nothing.
- **A file of an integration, e2e or visual suite:** out of scope — say so; do not validate it against these rules.
- **`GATES.md` has no test profile and the repository reveals no suite:** report that the project profile cannot be built, and validate only the rules that do not depend on it, stating which were skipped.
- **The project's rules contradict a rule here:** the project's wins; do not report the generic rule as violated.
- **The suite's language has no language file:** validate against the generic rules alone, read in the language's own idiom, and say so in the profile lines of the report.
- **No checklist can be found:** state that checklist alignment, and the notes the rules put there, were not verified. It is not a violation of the file.
- **Two test files for one source (S1):** the finding goes on the file whose name does not follow the profile.
- **Directory input:** one report per test file, then the summary with the folder's verdict, as OUTPUT describes.
