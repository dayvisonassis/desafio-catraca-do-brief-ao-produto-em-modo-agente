# Go — Integration Tests

> The language file of `references/integration-rules.md` for suites written in Go. It states
> those rules in the language's idiom and binds like them. The project's environment, helpers,
> data policy and commands still come from its `GATES.md`.

## Detection

- A `go.mod` owns the suite's sources, and its test files end in `_test.go`.
- The runner is `go test`, the toolchain's own. An assertion library a test file imports is the
  suite's style (S2), not another runner.

## Toolchain conventions

- **The toolchain fixes the names and the commands:** a test file is `<name>_test.go` in a
  package's directory, a test is a function `TestXxx(t *testing.T)`, and `go test` runs them.
  It does not say where an integration suite lives — a directory of its own, or beside the
  sources under a build constraint such as `//go:build integration` — nor its entry point or
  its environment: the repository has to show them, or the harness is not declared.
- **One selection** is a package, narrowed by `-run` to one test:
  `go test <package dir> -run '^TestName$'`. `-run` takes a regular expression and does not
  anchor it: `-run TestOrders` also runs `TestOrdersFilter`. A subtest is
  `-run '^TestName$/^case_name$'`, the spaces of its name written as underscores. A batch's
  selection is the package narrowed to the test functions of the file —
  `-run '^(TestA|TestB)$'`, or a prefix they share — and its count is checked against the file. A build
  constraint the suite needs goes in every command: `-tags integration`.
- **The count** — `go test` prints one line per package, and no count: add `-v` and count the
  `--- PASS`, `--- FAIL` and `--- SKIP` lines. Each subtest is one test — in the count, in the
  size of a batch, and in the checklist, where each has a row titled `TestName/case name`; the
  line of a parent that only runs subtests is not counted. A filter that matched nothing is
  green here: `ok … [no tests to run]`, exit code 0. A build constraint the
  command left out shows three ways: beside sources with no other test, `[no test files]`,
  green; beside sources that have unit tests, `ok` with those tests alone — `[no tests to run]`
  under the batch's `-run` — green too; in a directory whose every file carries it,
  `[setup failed]`: `build constraints exclude all Go files`.
- **The result cache.** A package line that ends in `(cached)` ran nothing: the toolchain
  repeated a result it had for the same files, and a file restored after a red run is the same
  file as before it. Add `-count=1` to every run whose count or result is read.
- **Flags** that may be added to the profile's commands: `-v`, `-count=1`, `-run`, `-json`.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S2** — the package clause and the assertions the suite's existing tests have: an `if` that
  calls `t.Errorf` or `t.Fatalf`, with the standard library alone, or the assertion library
  the suite already imports. The test files of a package
  share their identifiers: reuse a helper another test file of the package defines, and name a
  new one so that it cannot collide. The writer's files are formatted as `gofmt` formats them:
  `go fmt` may run on those files, and on no other; a validator does not audit formatting.
- **N1** — the group is the test file, named for the resource, or a parent test that runs
  subtests. A test's name says what the endpoint does and under which condition.
- **S6** — the environment is opened and closed where the profile says: in the `TestMain` of
  the test package, or by a helper each test calls, which registers its closing with
  `t.Cleanup`. In a `TestMain`, the closing comes after `m.Run()` and before `os.Exit`: a
  `defer` in the function that calls `os.Exit` never runs.
- **D3** — the guaranteed block is a `t.Cleanup` registered as soon as the record exists, or a
  `defer`: both run when the test fails, `t.Fatal…` and a panic included. In a test whose
  subtests call `t.Parallel()` it is `t.Cleanup` alone: the parent's `defer` runs before those
  subtests do. A second creation before the
  first one's cleanup is registered leaves the first uncovered.
- **D4** — a removal helper returns an error, and a call that drops it swallows the failure:
  `_ = remove(…)`, a bare call in a `defer` or in a cleanup, an `if err != nil {}` with nothing
  in it. Check it inside the cleanup with `t.Errorf`, naming what was left: the other cleanups
  still run, and the test fails.
- **D5** — cleanups run the last one registered first: register a parent's removal when the
  parent is created and the child's when the child is, and the child goes first.
- **V5** — the response is decoded into a type the test file declares, with its own JSON tags.
  Decoded into a type of the product, a renamed field passes: it is the tautology on the
  side of the actual value.
- **F1** — a `_test.go` file is test code: the toolchain compiles it only for `go test`, and it
  never ships. The writer creates and edits those files, and no other.
- **F5** — a skipped test is `t.Skip`, `t.Skipf` or `t.SkipNow`, or a build constraint that
  leaves the file out of the profile's command. A test asserts only by reaching `t.Error…` or
  `t.Fatal…`, itself or through a helper.
- **E4** — the test binary exits when its tests return: a connection, a listener or a goroutine
  left open does not hang the run here. What does is a `TestMain` that waits, and a process
  the suite started and left running with the test's output — `go test` waits for it.
- **E5** — red at the assertion is a `--- FAIL` line with a
  `<file>_test.go:<line>: <message>` line of the test's own — after it, or before it under
  `-v`; `[build failed]`, `[setup failed]` and a `panic:` are not the red run, and the inverted
  file still has to compile. Where the environment does not
  outlive the run, the temporary read of it is a test function declared last in the test file
  that logs what the environment holds, read with `-v`. The tests of a package run in the order
  of their files' names and of their declarations unless the command shuffles them — that run
  gets `-shuffle=off`, which wins over an earlier `-shuffle` — or they are parallel: in a test
  that calls `t.Parallel()` the read is the first `t.Cleanup` the test registers, which runs
  after its removals. It is named
  so that the batch's `-run` matches it, and its line is counted apart from the tests of the
  selection. A
  `TestMain` kept in another file stays as it is.

## Seams and doubles

F6 applies as written; the language adds nothing to it.

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| GO-1 | CRITICAL (D3) | removal placed after the assertions, outside a guaranteed block | a delete call as the test's last statements, in no `defer` and no `t.Cleanup`: any `t.Fatal…` above it skips it |
| GO-2 | CRITICAL (D4) | a removal failure swallowed | a removal whose error is dropped: `_ =`, a bare call in a `defer` or a cleanup, an `if err != nil {}` with an empty body |
| GO-3 | CRITICAL (D3) | a test's records created at suite level | records inserted in `TestMain`, or once for the package through `sync.Once`, that tests use, removed when the package ends or never |
| GO-4 | MAJOR (S6) | a teardown that never runs | a `defer` that closes the environment in a `TestMain` that calls `os.Exit` |
| GO-5 | MAJOR (S2) | two assertion styles in one suite | an assertion library imported in a suite whose tests call `t.Errorf` themselves, or the reverse |

## Entry point, environment, cleanup and counter

- **Entry point** — what the suite's existing tests use: the application's `http.Handler`
  served in memory with `httptest.NewRecorder`, a server started with `httptest.NewServer`,
  or a base URL.
- **Environment** — opened and closed as S6 says, through the profile's helpers.
- **Guaranteed cleanup** — `t.Cleanup`, registered when the record is created, with the
  removal's error checked (D3, D4).
- **Query counter** — the profile's `<counter>` wraps a call and returns how many statements it
  issued and their text. The call's result leaves through a variable the closure assigns.

## Canonical example

The query-growth test (`integration-rules.md`, "Query growth"), with the handler served in
memory. Its helper names are illustrative: write them with the suite's own. The rule ids in
its comments are for the reader of this file: leave them out of the project's test.
`countQueries` stands for `<counter>`, and `insertCustomer`/`deleteCustomer` and
`insertOrder`/`deleteOrder` for the suite's own seed and cleanup helpers. The seed helpers
insert directly and return the id (Q8); the cleanup helpers return an error when they removed
nothing.

```go
func TestListOrdersDoesNotGrowTheNumberOfQueriesWithTheNumberOfOrders(t *testing.T) {
	// One customer and one order of its own. The order is registered last, so removed first (D5)
	seed := func() {
		customerID := insertCustomer(t, db)
		t.Cleanup(func() {
			if err := deleteCustomer(db, customerID); err != nil {
				t.Errorf("left behind: %v", err) // never dropped (D4)
			}
		})
		orderID := insertOrder(t, db, customerID)
		t.Cleanup(func() {
			if err := deleteOrder(db, orderID); err != nil {
				t.Errorf("left behind: %v", err)
			}
		})
	}
	var response listResponse
	list := func() { response = getOrders(t, authHeader(principal)) }

	seed()
	// Unmeasured call with one record in place: caches that load per record fill here (Q6)
	list()
	one := countQueries(db, list)
	oneStatus, oneItems := response.Status, len(response.Items)

	// A distinct customer per order: a per-customer N+1 hides behind a shared one (Q7)
	for range 4 {
		seed()
	}
	list()
	five := countQueries(db, list)

	if oneStatus != http.StatusOK || response.Status != http.StatusOK {
		t.Fatalf("statuses = %d and %d, want 200 and 200", oneStatus, response.Status)
	}
	if len(response.Items) != oneItems+4 {
		t.Errorf("items = %d, want %d: the four added to the first call's", len(response.Items), oneItems+4)
	}
	if five.Count != one.Count {
		// The statements go in the message: two numbers alone would not show the repeated one (Q5)
		t.Errorf("queries = %d, want %d\none: %q\nfive: %q", five.Count, one.Count, one.Queries, five.Queries)
	}
}
```
