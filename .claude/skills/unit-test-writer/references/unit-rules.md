# Unit Rules — Unit Tests

> **Generic rules.** They bind every project and every language. The project's own facts (where
> tests live, the runner, the commands, its own hard rules) come from its `GATES.md`, and the
> language's idiom from one file of `references/languages/`; neither comes from this file. The
> `unit-test-validator` audits against these same rules.
>
> **Scope:** a project's unit suites — tests that run **one unit in isolation**: no real
> database, network, filesystem, clock or other process.

---

## Project profile — read it from `GATES.md` first

The test-profile section of `GATES.md` — at the repository root, unless the project keeps its
gate documentation elsewhere — is authoritative. Before writing or validating anything, build
this profile from it. When `GATES.md` is absent or silent on an item, take it from the project
as the fallback column says; never from memory of another project.

**A fallback reads what the repository shows in use** — a config file, a script in the manifest,
an existing test. A runner that is merely installed reveals nothing. A runner built into the
runtime or the toolchain reveals nothing either, **unless the language file says the toolchain
fixes the convention** ("Toolchain conventions"): then where tests live, how they are named and
the two commands are the toolchain's, the manifest alone identifies the suite, and the checklist
notes that the profile came from the convention.

| Item | What it is | Fallback when `GATES.md` does not state it |
|---|---|---|
| Suites | each unit suite: its id, the sources it covers, where its tests live and how they are named, and the gate that runs it | the runner's config — a config file, or the manifest script that runs the tests — for where tests live and how they are named; the sources are the tree the existing tests import from; a suite whose command needs no environment is a unit suite |
| Runner and language | the test runner, the language of a test file and its import or module form | the runner config and an existing test of the suite; the language as "Language" below resolves it |
| Commands | how to run one **selection** — the tests one run narrows to, never to be confused with "Suite selection", which picks the suite: a file, a package or a name filter, whichever the runner selects by — and how to run the whole suite, with any environment they need | the gate's command — with no `GATES.md`, the manifest's test script — and the runner's own way to run one selection |
| Project rules | the tracked path of the project's own rules for the suite — the order doubles must be installed in, banned APIs, shared helpers, what its framework needs | the conventions the suite's existing tests share — also when `GATES.md` says the project has no written rules; with none, the rules here and the language file, using the runner's own facilities for doubles |
| Test language | the natural language test code is written in | English |
| Documentation language | the natural language the checklist is written in | the language of the project's existing docs; English when there are none |
| Speed budget | the longest one unit test may take | 1 second |
| Coverage floor | the minimum coverage the project requires | none — cover what V2 requires |

Notation used below: `<suite>`, `<runner>`, `<language>`, `<run-one>` and `<run-suite>` (the two
commands).

A required item — suites, runner, commands — that neither `GATES.md` nor the repository reveals:
the writer stops with *"not resolved — environment: test profile not declared (<items>)"*, naming
every missing item, and writes nothing — no test and no checklist; the validator reports it in
its summary.

**Which suite a file belongs to** is defined once, in
`../evaluator/references/evaluation-report-schema.md` ("Suite selection"). In short: a test file
belongs to the suite whose test location contains it, a source file that needs tests goes to the
suite whose declared sources contain it, and the suite's kind — `unit` or `integration` —
selects the skill pair. That is enough when one suite's test location, or its declared sources,
contain the file; open the definition when none does, or more than one.

---

## Language — resolve it, then read its file

This is the one definition. `integration-rules.md` and the unit and integration skills refer to
it and do not restate it.

The language is a fact of the **suite**, never of the feature: one repository may hold suites in
two languages. Resolve it in this order, stopping at the first that answers:

1. the `language` input, when the caller gave one;
2. the test profile of `GATES.md`: the suite's entry, or what it states for all its suites;
3. the repository — the manifest that owns the suite's sources, and the suite's existing tests.

Then read `references/languages/<language>.md` in the folder of the writer of the suite's kind —
that one file and no other. It states these rules in the language's idiom and adds the
language's own anti-patterns, each with an id and a severity. It binds like the rules here. A
dialect uses its family's file.

| `<language>` | Also written as | Identified by | File |
|---|---|---|---|
| `javascript` | `typescript`, `js`, `ts`, `node` | a `package.json` that owns the sources; test files in JavaScript or TypeScript | `references/languages/javascript.md` |
| `python` | `py`, `python3` | a `pyproject.toml`, `setup.cfg`, `setup.py` or requirements file that owns the sources; test files in Python | `references/languages/python.md` |
| `go` | `golang` | a `go.mod` that owns the sources; test files that end in `_test.go` | `references/languages/go.md` |
| `rust` | `rs` | a `Cargo.toml` that owns the sources; tests that are functions marked `#[test]` | `references/languages/rust.md` |

A value matches a row when it names that row's language, whatever version or qualifier follows
it. A value from the input or the profile that matches no row is checked against the repository
before anything is concluded from it: when the repository's language has a row, that row's file
applies, and the checklist notes the value that did not match.

**No file for the language:** the generic rules alone apply, read in the language's own idiom,
and the checklist notes it. It is never a reason to stop.

---

## Boundary — what is NOT a unit test

| It asserts... | It belongs to | Not here because |
|---|---|---|
| An endpoint through the real stack — routing, middleware, a real database | the integration suite | it needs the environment a unit test must not touch |
| A user acting on a screen in a browser | the e2e suite | it needs the running app |
| A rendered measurement — contrast, height, density | the visual suite | a DOM emulator has no layout to measure |
| **One unit's logic, with everything that crosses the system boundary replaced** | **the unit suite** | — |

A source file with no logic of its own — a route table, a module that only wires others together
— has nothing a unit test can prove. It is covered where it runs: the integration suite.

---

## Structure

- **S1 — Location and name:** where the profile says tests of `<suite>` live, named as it says.
  One test file per source file — or one test module, where the language keeps unit tests inside
  the source file; extend the existing one rather than adding a second. When two exist, the one
  whose name does not follow the profile is the one out of place.
- **S2 — The suite's language and its idiom,** as the language file states it: the import or
  module form, the layout, the runner's own API. Never write for a runner other than `<runner>`.
- **S3 — Test code is in the profile's test language:** names, comments and identifiers.
- **N1 — Names state behavior:** the unit is the group, and each test says what the unit does and
  under which condition. A test of the unit's ordinary success may leave the condition implied;
  every other test names it.
- **S4 — Arrange, act, assert,** one behavior per test.
- **S5 — Independence:** no test depends on another, on run order, or on state another left
  behind.

## Isolation

- **I1 — Test the real unit.** Exercise the production unit itself. Never a copy, a
  re-implementation or a stand-in declared inside the test: it keeps passing while the real code
  is broken.
- **I2 — Replace what crosses the system boundary:** database, network, filesystem, queues,
  caches, other services' clients, the clock, randomness, and any library that loads hardware or
  a large model. No real I/O, ever: a boundary is replaced in every test that reaches it,
  whether or not the test asserts on it. The double goes at the seam nearest the unit: on the
  collaborator through which it reaches the boundary — a repository, an HTTP client, a
  publisher — rather than on the driver beneath it, when both can be replaced.
- **I3 — A double is in place before the unit binds to the real thing,** and so is any global
  or setting the unit reads while it loads. Where dependencies are resolved when a module loads,
  that is before the unit is loaded; where the unit receives them, it is when the unit is built.
  The language file says which applies. Order is part of the test.
- **I4 — A fresh double per test, and a fresh answer per call where an answer can be consumed
  only once.** A stream, a cursor, a one-shot channel, a builder that carries state: handed to
  several calls, it answers the first and leaves the others waiting, or reading nothing. An answer that is a plain
  value serves every call. Reset every double between tests.
- **I5 — Build the unit the simplest way that isolates it.** When it receives its collaborators
  as arguments, pass them directly — the doubles, and the collaborators I7 keeps real — instead
  of starting a framework's container to inject them — unless the project's rules say otherwise.
- **I6 — A double has the real collaborator's shape:** the same method names, and the same kind
  of return — asynchronous where the real one is asynchronous. A double of the wrong kind hides
  a real failure, or hangs. When the collaborator has no implementation in the repository, its
  shape is how the unit calls it.
- **I7 — Double only at the boundary.** A collaborator that is logic of the same codebase, or
  of a library — deterministic, with no I/O — runs real. A double there makes the test pass on wiring while the
  collaborator's real behavior drifts, and breaks on every refactor that keeps the behavior.
  The unit's tests cover the unit's own paths: a real collaborator's branches are tested in its
  own file, and so is a boundary the unit only hands on to it — a test of that boundary through
  the caller is welcome, never required by V2. A feature's contract may still commit the suite
  to one ("Contract coverage", in `../evaluator/references/evaluation-report-schema.md`): the
  writer covers it when it has the `feature`, and it is the `evaluator` that checks it — never a
  finding of the validator.
- **I8 — No seam, no unit test.** A boundary dependency is replaced through a **seam**: an
  argument, a constructor parameter, an interface the unit holds, a module the runner can
  substitute, a global the test can set and put back — the language file says what counts in
  the language. A behavior that reaches a
  boundary dependency with no seam — a client built inside the function, a concrete call nothing
  can stand in for — gets no unit test: its outcome in the checklist is
  `not unit-testable — no seam: <dependency>`. Never open the seam from here (F1), and never let
  the real dependency run (I2). Behaviors that do not pass through it are tested as usual. The
  writer's signal names the dependency: opening a seam is a change to production code, for
  whoever dispatched the writer to decide.

## Assertions

- **V1 — Behavior, not implementation.** Assert results, state, and the calls to collaborators
  that are part of the unit's contract — not private steps, and not call counts that are
  incidental.
- **V2 — Every public behavior:** the success path, each error path, and the boundaries of each
  input — empty, absent, zero, the maximum, the wrong type where the language allows one.
  **A boundary gets a test when the unit has logic for it, or the spec defines its outcome.**
  Inputs the unit handles through the same clause — one operand of a compound condition — are
  one boundary: one test of that clause covers it, and a test for each input is welcome, never
  required. Each clause still gets its own.
  A test of behavior the code decides and the spec does not mention (which way a tie rounds)
  asserts what the code does, and the checklist notes it; such a case is welcome, never required.
  An input the unit does not handle at all and the spec does not define — its result is an
  accident of the language — gets no test: record it, in the checklist and in the writer's
  signal, as `unhandled input: <the call> — <what the unit does with it>`, one line per kind
  of input, for whoever dispatched the writer — or a human — to decide what the unit should
  answer. A kind of input is one line however many points it fails at, each named on it, and
  when it fails inside a collaborator the unit hands it to; one the unit reads from the
  environment is written as the call with the variable set (`<the call> with <VARIABLE> set
  to <value>`). An error path that no handled input reaches while a collaborator runs real (I7) gets
  no test either, and no double is put in the collaborator's place to reach it: list it in the
  Notes as not covered, with no such line — no input reaches it. A boundary nothing declares (a
  maximum that does not exist) is not a case. The text an error gives — its message, its
  display or string form — needs no test of its own unless the spec defines it; a test of it is
  welcome. Asserting the message to tell which error was raised, where the language file asks
  for it, is part of asserting the error path, not a test of its text.
- **V3 — Deterministic.** The clock and randomness are controlled. No real timer and no sleep.
- **V4 — Asynchronous and concurrent work is waited to its end.** A test never finishes before
  the work the unit started does. Wait on the result, or advance a controlled clock; never wait
  a fixed time.
- **V5 — The expected value does not come from the code under test.** Write it as a literal, or
  derive it by another route than the one the unit takes — from the spec, by hand. An
  expectation recomputed the way the unit computes it — the same formula, the same helper, the
  unit's own output fed back — is a tautology: it passes whatever the code does, wrong included.
- **V6 — The assertion is as strong as the test's name.** An assertion that a wrong value
  also satisfies — a prefix or a part where the name states the whole value, an order comparison
  where it states one value, a check of type, presence or length where it states the content —
  proves less than the test claims: assert the value the name states. An expected error that
  any failure satisfies is V2's, in the form each language file names.

## Speed

- **P1 — A unit test runs in milliseconds.** One that exceeds the profile's speed budget signals
  a real dependency, a real timer, or a double that never answers. Fix the double. Never raise a
  timeout to make it pass.

## Cleanup

- **C1 — A test releases whatever it set up:** doubles reset, a controlled clock restored,
  listeners and subscriptions removed, framework test fixtures destroyed, globals put back.

## Forbidden

- **F1 — Modifying production code.** Production code is what ships in the delivered artifact. A
  test module the language keeps inside a source file, built only for tests, is test code,
  whether or not the language has a file here: the writer edits that module and no other line
  of the file. If a test fails, only the test is adjusted. When a test can only pass by
  asserting something the feature's spec contradicts, write it as the code behaves and say so in
  the checklist and in the writer's signal — the mismatch is for a human, or for whoever
  dispatched the writer, not for the test to hide. Such a test is a test of its own, named for
  what the code does, and its row gives the spec's value and the code's. A case the spec
  neither includes nor excludes is not a mismatch: it is behavior the spec does not mention
  (V2).
- **F2 — A real database, network call, file or process.**
- **F3 — A focused or skipped test left in the file, and a test with no assertion.**
- **F4 — Testing third-party code, or an accessor with no logic.**
- **F5 — Mutable state shared between tests:** something one test leaves for another. A binding
  that is rebuilt before every test is not shared.
- **F6 — A second test framework's API** in a suite that runs on `<runner>`.

---

## Project rules

When the profile names a project rules file, read it before writing: it is binding. Where it is
stricter than a rule here, it wins. Where it contradicts one, follow the project's and record it
in the checklist. The validator cites a project rule by its heading.

A project's rules are where its stack lives — which doubles its framework needs and in what
order, which testing utilities are banned, which helper builds a query double. None of that
belongs in this file.

---

## The checklist

Written in the profile's documentation language; test code follows the profile's test language.

- **With a feature:** `docs/<feature-id>-<kebab>/unit-test.md`, one section per source file,
  each with the three parts below. The
  folder is the one under `docs/` whose name starts with the feature id followed by `-`. When
  none or more than one matches, use the location below and say so in the notes.
- **Without one:** next to the test file, with the test file's extension replaced by
  `.unit-test.md` (`quote.service.test.mjs` → `quote.service.test.unit-test.md`). When no
  test file was written (I8 for every behavior), where that file's checklist would be. Where
  the language keeps unit tests inside the source file, that source file is the test file:
  for this path, in the writer's signal, and for the validator.

Three parts, in this order:

1. **Behaviors** — one row per behavior: the unit or method, the scenario, the doubles it needs,
   the expected result, and the test's title once written (empty until then) — or, in the
   title's place, for a behavior no test can reach, the outcome
   `not unit-testable — no seam: <dependency>` (I8).
2. **Notes** — everything these rules and the skill say to record "in the checklist": the
   language file applied, or that the language has none; a profile rebuilt from the repository
   or taken from the toolchain's convention; a project rule that won over a generic one;
   behavior pinned as the code behaves; an input or a behavior left uncovered, with the reason — it has
   no row; a default applied to an
   ambiguity; and each mismatch with the spec and each unhandled input, on a line of its own
   written as the signal writes it — `spec mismatch: <behavior> — spec: <x>; code: <y>`,
   `unhandled input: <input> — <what answers>`, any explanation after it — because whoever
   evaluates the feature looks for them here.
3. **Execution** — filled as the batches run: one line per batch and one for the whole suite: the command, how many tests
   ran, passed and failed, and the timing; for a batch, also its red run (E4). A correction adds
   one line of its own: the selection and its runs, with their timing — as flagged, corrected, red and restored.

A later dispatch keeps the rows it did not touch.

---

## Execution

```bash
<run-one>      # while writing: the batch's selection only
<run-suite>    # once, at the end
```

- **E1 — Run what you wrote.** Every batch is executed before the next is written, and its
  result is read: a test that was never run proves nothing.
- **E2 — Read the timing.** A batch that takes seconds has a P1 problem even when it is green.
  Read the time the tests took, not the time the command took to build or start.
- **E3 — Long output goes to a file.** Above about twenty tests, or when a run's failure blocks
  are long — a red run with stack traces —, redirect the reporter's output to a temporary file
  outside the repository and read its tail and the block of each failing test.
- **E4 — See every batch red once, and count what ran.** A test written after the code has never
  failed, so nothing yet shows that it can. Once the batch is green, invert the expectation of
  every test in it — in the test, never in production code — run the batch's selection once and
  confirm each test of the batch fails **at that assertion**, not while loading or building;
  then restore — from a copy of the green file kept outside the repository, never from git: a
  new test file is not in it, and a corrected one is there as it was flagged — and run once
  more: two runs per batch on top of its green one, never a pair per
  test. A test still green with its expectation inverted asserts nothing: rewrite it. A corrected test whose assertion changed gets the same two runs, inverted with anything but
  the value it was flagged with — the comparison negated or, for an expected error, another
  message or type: the flagged value put back would only be the test as it was flagged.
  - **What to invert:** the assertion on the result the test's name states — negate the
    comparison, or change the expected value. One red assertion
    proves that the test can fail; a test with several is not run once for each. For an expected
    error, change what is expected of it — its message, or its type where the runner reports
    another type as a failed assertion — so that what fails is the
    assertion, not the unit's own error surfacing. Where the assertion sits in a helper other
    tests share, change what the test passes to it, not the helper.
  - **What to count:** in both runs, the number of tests the runner executed is the number the
    selection holds — everything in it: the batch's tests, the earlier batches' and any the file
    already had. A selection that matched nothing is green too. In the red run, the tests that
    turned red are exactly the batch's.
