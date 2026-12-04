# Go — Unit Tests

> The language file of `references/unit-rules.md` for suites written in Go. It states those
> rules in the language's idiom and binds like them. The project's suites, commands and own
> rules still come from its `GATES.md`.

## Detection

- A `go.mod` owns the suite's sources, and its test files end in `_test.go`.
- The runner is `go test`, the toolchain's own. An assertion or mocking library a test file
  imports is the suite's style (S2), not another runner.

## Toolchain conventions

- **The toolchain fixes the convention.** A test file sits in the directory of the package it
  tests and is named `<name>_test.go`; a test is a function `TestXxx(t *testing.T)`; `go test`
  runs them. With no `GATES.md`, the `go.mod` identifies the suite: its tests live beside its
  sources, as `<source file>_test.go`; the whole suite is `go test ./...` from the module's
  root; one selection is as below. What the convention does not say is which packages are a
  unit suite: one whose tests need an environment — a build constraint such as
  `//go:build integration`, a `TestMain` that opens one — is not.
- **One selection** is a package, narrowed by `-run` to one test:
  `go test <package dir> -run '^TestName$'`. `-run` takes a regular expression and does not
  anchor it: `-run TestQuote` also runs `TestQuoteExpires`. A subtest is
  `-run '^TestName$/^case_name$'`, the spaces of its name written as underscores. A batch's
  selection is the package narrowed to the test functions of the file —
  `-run '^(TestA|TestB)$'`, or a prefix they share — and its count is checked against the file.
- **Count** — `go test` prints one line per package, and no count: add `-v` and count the
  `--- PASS`, `--- FAIL` and `--- SKIP` lines. Each subtest of a table is one test — in the
  count, in the size of a batch, and in the checklist, where each has a row titled
  `TestName/case name`; the line of a parent that only runs subtests is not counted. A filter
  that matched nothing is green here: `ok … [no tests to run]`, exit code 0.
- **The result cache.** A package line that ends in `(cached)` ran nothing: the toolchain
  repeated a result it had for the same files. A file restored after a red run is the same
  file as before it. Add `-count=1` to every run whose count or result is read.
- **Timing** — the seconds on each test's line under `-v`. The package line's time includes
  starting the test binary.
- **Flags** that may be added to the profile's commands: `-v`, `-count=1`, `-run`, `-json`.
  They change what is printed, cached or selected, never how a test runs.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S2** — the package clause the suite's existing tests have: the package's own name, where
  the test sees unexported names, or `<package>_test`, where it sees what an importer sees.
  Both may live in one directory. Assertions as the existing tests write them: an `if` that
  calls `t.Errorf` or `t.Fatalf`, with the standard library alone, or the assertion library
  the suite already imports. A table of cases run with `t.Run` is one behavior over several
  inputs (S4): cases that differ only in input and expected value are one behavior, and a
  table that mixes a success case with an error case is two tests. The test files of a package
  share their identifiers: reuse a helper another test file of the package defines, and name a
  new one so that it cannot collide. The writer's files are formatted as `gofmt` formats them:
  `go fmt` may run on those files, and on no other; a validator does not audit formatting.
- **N1** — the group is the test file, or a parent test that runs subtests. A test's name
  carries the unit, what it does and the condition, in the form the existing tests use; a
  subtest's name is its condition.
- **I2** — `t.TempDir()`, `os.CreateTemp` and `os.WriteFile` are the real filesystem, and
  `httptest.NewServer` opens a real socket. A unit that reads a file takes an `fs.FS` or an
  `io.Reader`, and the test hands it a `fstest.MapFS` or a `strings.Reader`; one that calls out
  takes an interface, or an `http.RoundTripper`. `httptest.NewRecorder` is in memory.
- **I3** — a unit binds to its collaborators when it is built, so a double passed to its
  constructor is in place. What binds earlier is a package-level variable: it is initialized
  once, before any test of the binary runs, and `t.Setenv` in a test is too late for a value a
  package initializer read. A test **of the same package** assigns the variable and puts it
  back with `t.Cleanup`, in every test whose assertion depends on it — and, where the variable
  holds a boundary (`var readRandom = rand.Read`), in every test that reaches it (I2); a helper
  that takes `t` may do both. The read itself is tested through the function the initializer
  calls, with `t.Setenv`, when there is one — a behavior V2 asks for, exported or not; a variable that is not set reads as an empty one
  through `os.Getenv`, and for `os.LookupEnv` it is `t.Setenv(key, "")` followed by
  `os.Unsetenv(key)`.
  Written inline (`var ttl = os.Getenv(…)`), it has no test: list it as not covered (V2).
- **I4** — an answer that can be consumed only once is an `io.Reader`, a channel, a
  `*sql.Rows`, an iterator over a source that keeps its place. A fake that returns one of them
  to two calls answers the first and gives the second nothing. Build the answer per call. A
  fake is fresh when the test builds it.
- **I6** — a double is a small type that implements the interface the unit holds, or a
  function value: the compiler holds it to the collaborator's shape, so I6 has no subject
  there. A generated mock only where the suite's tests already use one.
- **V1** — a test in `<package>_test` cannot reach a private step.
- **V2** — the wrong type is not a boundary: the compiler refuses it. It is one where the unit
  takes `any`, or an interface it switches on. The absent value is `nil` — a pointer, a slice,
  a map, an interface, a function — and the zero value of anything else. An accidental result
  is a panic the runtime raises from inside the unit: a nil dereference, an index out of
  range. An error path is asserted by which error it is — `errors.Is`, `errors.As` — or by its
  message where the unit states one.
- **V3** — a clock the unit calls directly, `time.Now()`, is controlled inside a
  `testing/synctest` bubble (Go 1.25 or newer): `synctest.Test(t, func(t *testing.T) { … })`
  starts it at a fixed instant and moves it only while every goroutine of the bubble waits.
  Outside one, the unit has to hold its clock — an interface, a `func() time.Time`.
- **V4** — a goroutine the unit starts is waited for: a channel, a `sync.WaitGroup`, or
  `synctest.Wait()` inside a bubble. `t.Error…` called from a goroutine after its test
  returned is never that test's failure: the test is reported as passed, and the call panics
  the binary if a test is still running, or is lost in a green run if none is.
- **P1** — a double that never answers hangs the test until `go test` gives up — after ten
  minutes, unless the command says otherwise — with `panic: test timed out` and the name of
  the test. A `-timeout` raised to let a test pass is the raised timeout.
- **C1** — `t.Cleanup` runs when the test ends, failed or not, the last one registered first;
  `defer` runs too, but before any subtest that called `t.Parallel()`. `t.Setenv` and `t.Chdir` put back what they set. A package variable a test
  assigns is put back by a cleanup that test registers.
- **F5** — a test that assigns a package variable, or calls `t.Setenv`, does not call
  `t.Parallel()`: the second panics, and the first is a race.
- **F1** — a `_test.go` file is test code: the toolchain compiles it only for `go test`, and it
  never ships. The writer creates and edits those files, and no other. A file such as
  `export_test.go`, which hands an unexported name to an external test package, is one of them.
- **F3** — a skipped test is `t.Skip`, `t.Skipf` or `t.SkipNow`, or a build constraint that
  leaves the file out. A test asserts only by reaching `t.Error…` or `t.Fatal…`, itself or
  through a helper: a comparison whose result is dropped asserts nothing, and a guard on the
  returned error alone is not the assertion of the result the test's name states.
- **F6** — `go test` is the one runner, and an assertion or mocking library runs on it: one
  imported beside what the suite uses — any, in a suite on the standard library alone — is the
  suite's style (S2, GO-9), never an F6 finding. F6 is a framework that brings its own suites
  in place of `TestXxx` functions.
- **E4** — red at the assertion is a `--- FAIL` line with a
  `<file>_test.go:<line>: <message>` line of the test's own — after it, or before it under
  `-v`. `[build failed]`, `[setup failed]` and a `panic:` are not the red run. To invert, negate
  the condition that guards `t.Errorf`, or change the expected value; for an expected error,
  negate the guard or expect another error: both fail at `t.Errorf`. The file still has
  to compile: an import or a variable the inversion leaves unused is a build failure, and so
  is a format verb that does not fit its argument, which `go vet` checks with the tests.

## Seams and doubles

- A seam is one of:
  - an interface, or a function value, the unit receives — as an argument, a constructor
    parameter or a field (I5);
  - a package-level variable — a function, an interface (`var now = time.Now`) or a plain
    setting — assigned and put back by a test of the same package; in a suite of
    `<package>_test`, through an `export_test.go` (F1);
  - the clock, inside a `testing/synctest` bubble;
  - the process environment, through `t.Setenv`; and the working directory, through
    `t.Chdir`, for a unit that reads which directory it is in — never for a file the unit
    opens by a relative path.
- **No seam** is the common case here, since nothing replaces a package at link time: the unit
  builds the boundary dependency itself — `sql.Open`, `&http.Client{}`, `os.OpenFile` — or
  calls a package function that reaches the boundary — `os.ReadFile`, `http.Get`,
  `rand.Read`, `time.Now()` on a toolchain older than Go 1.25, which has no bubble — or holds a
  concrete type of the codebase that reaches the boundary, where an interface would stand (I8).
  A standard-library value built around a double — an `*http.Client` over a fake
  `http.RoundTripper` — is a seam. Pointing the real dependency somewhere harmless — a temporary directory, a
  local server, an in-memory database on the real driver — is not a seam: the real thing
  still runs.

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| GO-1 | CRITICAL (I3) | a value a package initializer read, set after the fact | `t.Setenv` or `os.Setenv` in a test for a variable a package-level `var … = …` reads, with no assignment to that package variable |
| GO-2 | CRITICAL (I4) | one single-use answer handed to several calls | a fake that returns one `io.Reader`, one channel or one `*sql.Rows`, built once, to every call; a plain value returned to every call is not this |
| GO-3 | CRITICAL (P1) | a fixed wait | `time.Sleep` in a test, outside a `synctest` bubble; a raised `-timeout` |
| GO-4 | CRITICAL (I2) | the real filesystem or a real socket through the test library | `t.TempDir()`, `os.CreateTemp`, `os.WriteFile`, `httptest.NewServer` or `net.Listen` in a unit test |
| GO-5 | CRITICAL (F5) | state shared between tests | a package-level fake or variable that tests change with no cleanup that puts it back, or in a test that calls `t.Parallel()` |
| GO-6 | CRITICAL (F3) | a check that asserts nothing | the result the test's name states guarded by no `t.Error…` or `t.Fatal…`, in the test or in a helper: a comparison whose result is dropped, an error assigned to `_`. An `if err != nil { t.Fatalf }` above it is not that guard |
| GO-7 | MAJOR (V4) | an assertion made where the test does not wait | `t.Error…` or `t.Fatal…` inside a `go func` the test does not wait for |
| GO-8 | MAJOR (V2) | an expected error any failure satisfies | `if err == nil { t.Error… }` and nothing more, where the unit returns errors a caller tells apart |
| GO-9 | MAJOR (S2) | two assertion styles in one suite | an assertion or mocking library imported in a suite whose tests call `t.Errorf` and write their doubles by hand, or the reverse |

## Canonical example

A unit that receives a client and a clock through its constructor, and reads one package
variable when it runs. The names are illustrative: write the test with the suite's own. A
rule id in a comment is for the reader of this file: leave it out of the project's test.

```go
package shipping

import (
	"errors"
	"testing"
	"time"
)

// The collaborator's own shape: the compiler refuses a method it does not have (I6)
type fakeRates struct {
	cents int64
	err   error
}

func (f fakeRates) RateFor(region string) (int64, error) { return f.cents, f.err }

type fixedClock struct{ at time.Time }

func (c fixedClock) Now() time.Time { return c.at }

func newEstimator(rates fakeRates) *Estimator {
	return NewEstimator(rates, fixedClock{at: time.Date(2026, 3, 2, 9, 0, 0, 0, time.UTC)})
}

func TestEstimateChargesTheRegionRateForEachKilogram(t *testing.T) {
	estimator := newEstimator(fakeRates{cents: 750})

	got, err := estimator.Estimate("north", 2)

	if err != nil {
		t.Fatalf("Estimate(north, 2) returned %v", err)
	}
	if got.Cents != 1500 {
		t.Errorf("Estimate(north, 2) = %d cents, want 1500", got.Cents)
	}
}

func TestEstimateShipsFreeFromTheFreeWeightOn(t *testing.T) {
	// A package variable the unit reads when it runs: assigned here, put back when the test ends
	previous := freeFromKg
	freeFromKg = 10
	t.Cleanup(func() { freeFromKg = previous })
	estimator := newEstimator(fakeRates{cents: 750})

	got, err := estimator.Estimate("north", 10)

	if err != nil {
		t.Fatalf("Estimate(north, 10) returned %v", err)
	}
	if got.Cents != 0 {
		t.Errorf("Estimate(north, 10) = %d cents, want 0", got.Cents)
	}
}

func TestEstimateRefusesAWeightThatIsNotPositive(t *testing.T) {
	cases := []struct {
		name     string
		weightKg int
	}{
		{"zero", 0},
		{"negative", -1},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := newEstimator(fakeRates{cents: 750}).Estimate("north", tc.weightKg)

			if !errors.Is(err, ErrWeightNotPositive) {
				t.Errorf("Estimate(north, %d) error = %v, want ErrWeightNotPositive", tc.weightKg, err)
			}
		})
	}
}
```
