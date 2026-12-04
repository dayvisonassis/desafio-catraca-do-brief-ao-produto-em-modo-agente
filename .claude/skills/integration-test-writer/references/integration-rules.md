# Integration Rules — Integration Tests

> **Generic rules.** They bind every project and every language. The project's own facts (the
> environment, the helpers, the removal order, the commands) come from its `GATES.md`, and the
> language's idiom from one file of `references/languages/`; neither comes from this file. The
> `integration-test-validator` audits against these same rules.
>
> **Scope:** a project's integration suites — tests that send a real request through the real
> stack (routing, middleware, handler, data access) against **a real test environment**, and
> assert what comes back and what changed.

---

## Project profile — read it from `GATES.md` first

The test-profile section of `GATES.md` — at the repository root, unless the project keeps its
gate documentation elsewhere — is authoritative. Before writing or validating anything, build
this profile from it. When `GATES.md` is absent or silent on an item, take it from the project
as the fallback column says; never from memory of another project.

**A fallback reads what the repository shows in use** — a config file, a script in the manifest,
an existing test or helper. A tool that is merely installed reveals nothing. Where the language
file says the toolchain fixes the convention ("Toolchain conventions"), where tests live, how
they are named and the two commands are the toolchain's; the entry point and the environment are
never a convention — the repository has to show them.

| Item | What it is | Fallback when `GATES.md` does not state it |
|---|---|---|
| Suites | each integration suite: its id, what it covers, where its tests live and how they are named, and the gate that runs it | the runner's config — a config file, or the manifest script that runs the tests — for where tests live and how they are named |
| Runner and language | the test runner, the language of a test file and its import or module form | the runner config and an existing test of the suite; the language as "Language" below resolves it |
| Commands | how to run one **selection** — the tests one run narrows to, never to be confused with "Suite selection", which picks the suite: a file, a package or a name filter, whichever the runner selects by — and the whole suite, with the environment they need (the variable that selects the test configuration, say) | the gate's command, and the runner's own way to run one selection |
| Entry point | how a test reaches the system: the app object handed to an in-process HTTP client, a base URL, a test client the framework provides | what the suite's existing tests import |
| Environment | what the suite runs against — a dedicated test database, containers, an in-memory substitute — and the helpers that open and close it, with what they return (a seeded user, a tenant) | the suite's existing setup and teardown helpers |
| Authentication | the helper that produces a credential for a test principal | the helper existing tests use |
| Data policy | the records a test must never touch, how a test creates its own, the removal order per entity (children before parents), and whether the suite isolates tests another way — a transaction rolled back per test, a database per worker | the defaults of D1–D8 |
| Query counter | the helper that counts the statements one call issues, what it observes, and where the query-growth check applies | none: this project has no query-growth check |
| Project rules | the tracked path of the project's own rules for the suite | the conventions the suite's existing tests share — also when `GATES.md` says the project has no written rules |
| Test language | the natural language test code is written in | English |
| Documentation language | the natural language the checklist is written in | the language of the project's existing docs; English when there are none |

Notation used below: `<suite>`, `<language>`, `<run-one>`, `<run-suite>`, `<counter>`.

A required item — suites, runner, commands, entry point, environment — that neither `GATES.md`
nor the repository reveals: the writer stops with *"not resolved — environment: integration
harness not declared (<items>)"*, naming every missing item, and writes nothing — no test and no
checklist; the validator reports it in its summary.

**Which suite a file belongs to** is defined once, in
`../evaluator/references/evaluation-report-schema.md` ("Suite selection"). The suite is the one
whose test location contains the file, or whose declared sources contain the target; open the
definition when none does, or more than one.

## Language

The suite's language is resolved, and mapped to a file, as
`../unit-test-writer/references/unit-rules.md` defines in its section "Language" — the one
definition. **Open that section:** it holds the order of resolution and the table that says which
file serves a language (TypeScript, for one, is served by `javascript.md`). Then read this
writer's `references/languages/` file for it — that one file. It states these rules in the
language's idiom and adds its own anti-patterns, and it binds like the rules here. With no file
for the language, the generic rules alone apply, and the checklist notes it.

---

## Boundary — what is NOT an integration test

| It asserts... | It belongs to | Not here because |
|---|---|---|
| One unit's logic, with what crosses the system boundary replaced | the unit suite | it needs no environment |
| A user acting on a screen in a browser | the e2e suite | it needs the running app and a browser |
| A rendered measurement | the visual suite | nothing here renders |
| **A request through the real stack, and its effect on real data** | **the integration suite** | — |

---

## Structure

- **S1 — Location and name:** where the profile says tests of `<suite>` live, named as it says.
- **S2 — The suite's language and its idiom,** as the language file states it: the import or
  module form, the layout, the runner's own API.
- **S3 — Test code is in the profile's test language:** names, comments and identifiers.
- **N1 — Names state behavior:** the group names the endpoint, and each test says what it does and
  under which condition. A test of the endpoint's ordinary success may leave the condition
  implied; every other test names it.
- **S4 — Arrange, act, assert,** one behavior per test.
- **S5 — Independence:** no test depends on another, on run order, or on data another created.
- **S6 — The environment is opened in the suite's setup and closed in its teardown,** through
  the profile's helpers. A suite that opens it and never closes it leaks into the next one.

## Data — the environment is the same before and after

- **D1 — Never change or remove what the test did not create:** seed records, configuration,
  the principal the setup helper returned.
- **D2 — A test creates its own records,** through the product's API or the profile's helpers.
- **D3 — Cleanup always runs.** A test that creates data removes it in a block that runs even
  when the test fails — the language's guaranteed block inside the test, or a test-scoped
  fixture's teardown; the language file names them. A suite-level teardown is a second net,
  never the only one: it does not run when the process dies mid-suite. A record created only
  to be removed at once — the next statement removes it, before anything that can fail — needs
  no block. A record is inside the block when nothing that can fail stands between its creation
  and the block: a second creation before the block leaves the first uncovered.
- **D4 — Every removal is attempted, and none fails silently.** One failed removal must not stop
  the others, so each is isolated; and after all were attempted, a failure is surfaced naming
  what was left behind. A removal failure that is swallowed is never acceptable.
- **D5 — Children before parents,** in the removal order the profile declares.
- **D6 — By stored id only.** No broad delete, no truncate.
- **D7 — When the suite isolates another way** — a rollback per test, a database per worker —
  **and the profile says that mechanism replaces cleanup**, D3 to D6 are met by it. Do not add
  manual cleanup on top. A private database is not that by itself: when the profile's data policy
  names removal helpers or a removal order, D3 to D6 apply as written.
- **D8 — In an environment that other tests or runs share, a created record carries a unique
  token** where a field allows one. It is how a record left behind is traced to its test, and
  how E5 finds a batch's records. In an environment private to the run, a token is welcome,
  never required.

## Authentication

- **A1 — The credential comes from the profile's helper,** for a principal the suite's setup
  returned. Never a hard-coded token, never a real account. The deliberately invalid credential
  of an authentication test is test input, not a credential: build it in the test.
- **A2 — An authenticated request carries the credential the way the API expects.**

## Assertions

- **V1 — Every request asserts its status.** A success also asserts the body's structure and
  values; a failure asserts the error's shape. In a list that also shows records the test did
  not create, the values are asserted on the test's own items (V4).
- **V2 — Coverage minimums,** for each endpoint in scope: success; authentication (missing and
  invalid credential) and authorization (insufficient permission); validation (missing field,
  wrong type, out of range); not found; boundaries; relationships and integrity; hostile input
  (an injection string or markup is stored or refused, never executed); and **query growth**,
  where its scope below says so. **A category the endpoint cannot exhibit** — no role is
  required, there is no input to validate, there is no id to miss — gets no invented test: record
  it in the checklist as not applicable, with the reason. Each case named in parentheses is a
  case of its own; one request serves two categories when the input is the same — zero is both
  out of range and the boundary — and its row names both. Hostile input applies to a field that
  takes free text; for a typed field, the wrong-type case covers it. A filter that matches nothing is the not-found case of a list,
  whatever status answers it; for an optional input, the missing-field case is the input
  present with no value, where the endpoint answers that differently from its absence; for a
  required path parameter, it is the segment there and empty, when the route still reaches the
  handler with it — refused by the same check as a value of the wrong type, the wrong-type test
  covers it and the checklist says so — and a path without the segment is another route, so the
  case is not applicable. An input the endpoint does not handle and the spec does not
  define — what answers is the stack's generic failure, a 5xx — gets no test: record it, in the
  checklist and in the writer's signal, as `unhandled input: <the request> — <the status and
  body that answer>`, one line per kind of input, for whoever dispatched the writer — or a human
  — to decide what the endpoint should answer; the answer is seen by sending the request through
  the profile's entry point outside the test file — what it created removed as the data rules
  say — or read from the code when no request can be sent. A boundary nothing declares (a maximum that does not exist) is not a case. A branch no request reaches in the test
  environment gets no test either: list it in the Notes as not covered, with no such line. No
  test pins that generic failure as the endpoint's behavior. Where the spec does define the input's outcome and the generic failure
  answers instead, it is a mismatch with the spec, written and reported as F1 says.
- **V3 — An effect is verified, not assumed.** A write is confirmed by reading the record back,
  not only by the response that announced it.
- **V4 — No dependence on what happens to be in the environment.** Compare against what the
  test created, never against a literal count: shared fixtures may put other rows in view.
- **V5 — The expected value does not come from the code under test.** Write it as a literal, or
  from what the test itself sent and created. An expected body or record rebuilt with the
  product's own serializer, mapper or query is a tautology: it passes whatever the code does,
  wrong included. Comparing one response of the product with another, as Q2 does for the two
  sizes, is not that: neither is an expected value.
- **V6 — The assertion is as strong as the test's name.** An assertion that a wrong response
  also satisfies — a status range where the name states one status, a part of a message where it
  states the whole, a check of presence or of length where it states the content — proves less
  than the test claims: assert what the name states.

---

## Query growth — the runtime check for N+1

**This section applies only when the profile declares a query counter.** Without one, the
project has no query-growth check, and no outcome is recorded.

N+1 is the number of queries **growing with the number of records**, so it is measured, not
estimated. Call the same endpoint over two data sizes and require the same count. `<counter>`
wraps a call and returns how many statements it issued, their text, and the call's result.

### Scope and outcomes

This is the one definition. The writer, the validator, the spec-writer and the evaluator refer to
it and do not restate it.

A growth test is **required** for an endpoint when all of these hold:
1. it is a **read** endpoint;
2. the feature creates it or changes its data access (its handler or its data-access code is in
   the feature's diff). When no feature dispatched the writer, the endpoint is the one the writer
   was asked to test;
3. its response lists records, or reads related records per listed record, loaded through what
   `<counter>` observes, in a number that follows data the test can seed and remove.

For every endpoint that the feature creates or whose data access it changes, the checklist
records **exactly one** outcome:

| Outcome | When |
|---|---|
| the title of its growth test | the three conditions hold |
| `not measurable — write endpoint` | it creates, changes or removes; previews and imports included (Q3) |
| `not measurable — source not counted` | the records do not come through what `<counter>` observes (another service, an external API, the filesystem) |
| `not measurable — fixed-size result` | an aggregate, time buckets, a top-N, one record read by its id: the size does not follow the seeded records |
| `not measurable — not seedable` | the records cannot be inserted directly (Q8) and removed under the data rules above |
| `not measurable — per-item query allowlisted: <entry>` | the growth is an approved gate exception. The growth test is removed, never relaxed (Q1) |
| `pre-existing N+1 — <the repeated statement> — loop <file:line>, call <file:line>` | the test is red, and **neither** the loop **nor** the call that repeats is in the branch's diff against the base |

No other reason is accepted. A loop the feature wrote around a legacy helper that queries is the
feature's N+1, even when the repeated statement is legacy. For a `pre-existing N+1`, the red test
is **not committed**: the outcome names the statement and both locations, the evaluator checks
them against the diff, and it reports the outcome as a Finding for the legacy migration.

**A growth test that is red on the feature's own code stays red.** It is the finding, not a test
to adjust: keep it as written, never relax it (Q1), record its title as the endpoint's outcome,
and report it as red, with the statement that repeats. Whoever dispatched the writer treats it as
a failure of the code.

### The test

Seed one record, make one unmeasured call, measure; seed more records, make one unmeasured call,
measure again; assert both statuses, the larger result's size against the smaller one's, and the
same number of statements — all inside a block that guarantees the removal of everything
seeded. The language file carries a worked example ("Canonical example"); with no file for the
language, build the test from the rules below.

- **Q1 — Two sizes, the same count, no tolerance.** The larger call runs exactly as many
  queries as the smaller one. Never an absolute budget, a "less than or equal", or a margin. The
  fixed cost of a request (session, permissions, tenant lookup) is the same in both calls and
  cancels out; a margin is exactly the room an N+1 needs.
- **Q2 — The larger call reflects the added records.** Assert both statuses, and that the larger
  result has the smaller one's size plus the records added. Compare against the smaller call,
  never a literal (V4). When the endpoint paginates, filter the request to the test's own
  records, or the page size can hide the growth.
- **Q3 — Read endpoints only.** A write may leave work running after its response — auditing,
  events — which lands in the next measurement.
- **Q4 — The data follows the data rules above:** guaranteed cleanup, children before parents,
  only what the test created. Seeding the extra records in a loop is test code, not the N+1
  under test.
- **Q5 — A red run shows the statements.** Assert on the list of statements in a way that prints
  it on failure, so the repeated one is visible — with a runner whose assertions do not print the
  list, put it in the assertion's message: the larger call's list at least, where the repeated
  statement shows, and the smaller call's beside it where that helps. Do not compare the two
  lists for equality: a query over a set of ids changes its text with the number of ids.
- **Q6 — Seed, then make one unmeasured call, then measure, before each measurement.** The
  first request of a process fills caches and opens lazy connections, a cache that loads per
  record fills on the first call that sees one, and a cache can expire between the two
  measurements. Without those calls, one measurement counts the cache fill, and a real N+1 can
  hide in exactly that difference. An unmeasured call is a warm-up, not a result under test:
  V1 does not ask for its status.
- **Q7 — Give each extra record its own related record.** An N+1 that loads one relation per
  item repeats the same statement when all items share one relation, and code that deduplicates
  those statements hides it. Seed distinct relations, or the test measures nothing.
- **Q8 — Seed with direct inserts, never through a write endpoint.** A write endpoint's
  after-response work lands in the next measurement. This is Q3's reason, applied to the seed.

---

## Forbidden

- **F1 — Modifying production code.** Production code is what ships in the delivered artifact;
  a test module the language keeps inside a source file, built only for tests, is test code,
  and an edit there stays inside it. If a test fails, only the test is adjusted. When a test
  can only pass by asserting something the feature's spec contradicts, write it as the code
  behaves and say so in the checklist and in the writer's signal: a test of its own, named for
  what the code does, whose row gives the spec's value and the code's. A growth test is the one
  exception: red on the feature's
  own code, it is neither adjusted nor removed ("Scope and outcomes").
- **F2 — Leaving data behind, or removing data the test did not create.**
- **F3 — Cleanup only in a suite-level hook** for data a test created (D3).
- **F4 — An external script that populates data.** A test creates what it needs.
- **F5 — A focused or skipped test, or a test with no assertion.**
- **F6 — Replacing the thing under test.** A mocked handler, router or data-access layer makes
  it a unit test in the wrong suite. Only a system outside the project's control — a third
  party's API — may be replaced, at its boundary.

---

## Project rules

When the profile names a project rules file, read it before writing: it is binding. Where it is
stricter than a rule here, it wins. Where it contradicts one, follow the project's and record it
in the checklist. The validator cites a project rule by its heading.

---

## The checklist

Written in the profile's documentation language; test code follows the profile's test language.

- **With a feature:** `docs/<feature-id>-<kebab>/integration-test.md`. The folder is the one
  under `docs/` whose name starts with the feature id followed by `-`. When none or more than
  one matches, use the location below and say so in the notes.
- **Without one:** next to the test file, with the test file's extension replaced by
  `.integration-test.md` (`orders.test.js` → `orders.test.integration-test.md`).

Four parts, in this order:

1. **Tests** — one row per test: its name, objective, input, expected status and response.
2. **Query growth** — only when the profile declares a query counter: one row per endpoint the
   feature creates or whose data access it changes, each with exactly one outcome of "Scope and
   outcomes". A growth test left red on the feature's own code keeps its title as the outcome;
   the line under the table says it is red, with the statement that repeats and where.
3. **Notes** — everything these rules and the skill say to record "in the checklist": the
   language file applied, or that the language has none; a profile rebuilt from the repository
   or taken from the toolchain's convention; a project rule that won over a generic one; a
   coverage category that does not apply; behavior written as the code behaves; a gap no helper
   can close; a branch left uncovered; a default applied to an ambiguity; and each mismatch with the spec and each
   unhandled input, on a line of its own written as the signal writes it — `spec mismatch:
   <behavior> — spec: <x>; code: <y>`, `unhandled input: <input> — <what answers>`, any
   explanation after it — because whoever evaluates the feature looks for them here.
4. **Execution** — filled as the batches run: one line per batch and one for the whole suite: the command, how many tests
   ran, passed and failed, and the name of every failing test; for a batch, also its red run
   (E5). A correction adds one line of its own: the selection and its runs — as flagged, corrected,
   red and restored.

A later dispatch keeps the rows it did not touch.

---

## Execution

```bash
<run-one>      # while writing: the batch's selection only
<run-suite>    # once, at the end
```

- **E1 — Run with the environment the profile's commands declare.** A suite pointed at the
  wrong configuration writes into the wrong database.
- **E2 — Run what you wrote,** batch by batch, and read the result.
- **E3 — Long output goes to a file.** Above about twenty tests, or when a run's failure blocks
  are long — a red run with stack traces —, redirect the reporter's output to a temporary file
  outside the repository and read its tail and the block of each failing test.
- **E4 — A run that hangs at the end has a handle left open** — a connection the suite's
  teardown did not close (S6). Fix the teardown; a flag that forces the process to exit is a
  diagnosis aid, not the fix.
- **E5 — See every batch red once, and count what ran.** A test written after the code has never
  failed, so nothing yet shows that it can. Once the batch is green, invert the expectation of
  every test in it — in the test, never in production code — run the batch's selection once and
  confirm each test of the batch fails **at that assertion**, not while loading or building,
  and that its cleanup still ran; then restore — from a copy of the green file kept outside the repository, never from git: a
  new test file is not in it, and a corrected one is there as it was flagged — and run once
  more: two runs per batch on top of
  its green one, never a pair per test. A test still green with its expectation inverted
  asserts nothing: rewrite it. A growth test left red on the feature's own code is already its
  proof; a green one is inverted like any other. A corrected test whose assertion changed gets the same two runs, inverted with anything but
  the value it was flagged with — the comparison negated or, for an expected error, another
  message or type: the flagged value put back would only be the test as it was flagged.
  - **What to invert:** the assertion on the status or value the test's name states — negate the
    comparison, or change the expected value; where the assertion sits in a helper other tests
    share, change what the test passes to it, not the helper. One red
    assertion proves that the test can fail; a test with several is not run once for each.
  - **What to count:** in both runs, the number of tests the runner executed is the number the
    selection holds — everything in it: the batch's tests, the earlier batches' and any the file
    already had. A selection that matched nothing is green too. In the red run, the tests that
    turned red are exactly the batch's; a growth test left red on the feature's own code was red
    before and stays so.
  - **How the cleanup shows:** after the red run, the environment holds none of the records the
    batch created. A failed assertion is exactly when a removal placed after it is skipped, so
    read the environment, not the absence of an error: look for the records by the token D8
    gives them or, in a private environment, list what is there beyond the seed. Where the
    environment does not outlive the run, read it with a temporary line that runs before the
    environment closes — in the suite's teardown when the test file holds it, otherwise in a
    hook or fixture added to the test file for that run, never in a file the suite shares. It is
    removed with the inversions.
