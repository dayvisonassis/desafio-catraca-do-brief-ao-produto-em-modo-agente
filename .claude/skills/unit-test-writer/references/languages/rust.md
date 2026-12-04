# Rust — Unit Tests

> The language file of `references/unit-rules.md` for suites written in Rust. It states those
> rules in the language's idiom and binds like them. The project's suites, commands and own
> rules still come from its `GATES.md`.

## Detection

- A `Cargo.toml` owns the suite's sources, and its tests are functions marked `#[test]`.
- The runner is `cargo test`, the toolchain's own, which builds the tests on libtest. An
  assertion, mocking or parametrizing crate a test imports is the suite's style (S2), not
  another runner.

## Toolchain conventions

- **The toolchain fixes the convention, and the test file is the source file.** A unit test is
  a `#[test]` function in a module marked `#[cfg(test)]`, kept in the file of the code it
  tests: by convention `mod tests`, the last item of the file. With no `GATES.md`, the
  `Cargo.toml` identifies the suite: its tests live inside its sources; the whole suite is
  `cargo test --lib` from the package's root — `--bins` for the sources an executable's root
  (`main.rs`, `src/bin/`) declares and the library does not, and in a package with no
  library; a selection uses the same flag. Wherever the rules say "the test file" — where the
  checklist goes (`estimator.rs` → `estimator.unit-test.md`), what the signal lists, what a
  validator audits, a report's `testFile` — it is that source file, and the test code in it
  is the module (F1). A source file with no such module has no tests yet. Where the module is
  a file of its own — `#[cfg(test)] mod tests;`, the tests in `<source name>/tests.rs` — the
  source file is still the test file for the checklist, the signal, a validator and
  `testFile`; the file the writer edits, copies and restores (E4) is that `tests.rs`, and a
  validator audits it in the source's report, never in one of its own. What the convention does not say
  is which tests are a unit suite: one that needs an environment is not, wherever it lives,
  and the crates of `tests/` are a suite of their own, for the profile to place.
- **One selection** is a test binary narrowed by a name filter: `cargo test --lib <filter>`.
  The filter is a substring of the test's path, `<module path>::tests::<function>`:
  `estimate_refuses` also runs `estimate_refuses_a_weight_that_is_not_positive`. One test is
  `cargo test --lib -- --exact <the whole path>`; `--exact` with the function's name alone
  matches nothing. A batch's selection is the path of the file's test module with its closing
  `::` — `cargo test --lib shipping::estimator::tests::` — which the tests of a child module
  in another file do not share; its count is checked against the module. In the crate's root
  file (`lib.rs`, `main.rs`) that path is `tests::`, which every module's tests contain: name
  the batch's tests after `--exact`, several at once
  (`cargo test --lib -- --exact tests::a tests::b`). In a workspace, run from the package's
  root or with `-p <package>`.
- **Count** — each test binary prints `running N tests`, a line per test, and
  `test result: … N passed; N failed; N ignored; … N filtered out`. `cargo test` with no
  target flag runs several binaries — the library's unit tests, each executable's, each file
  of `tests/`, the doc-tests — and stops after the first that fails; `--no-fail-fast` runs
  them all. libtest has no subtests: a loop over cases inside one `#[test]` is one test — in
  the count and in the size of a batch — which stops at the first case that fails; in the
  checklist each case keeps its row, with that test's title. `-- --list` prints the tests a
  selection holds without running them. A filter that matched nothing is green here:
  `running 0 tests`, exit code 0.
- **A doc-test is not a unit test.** A code block in a `///` or `//!` comment, run by
  `cargo test --doc` and by `cargo test` with no target flag, is documentation: it is
  production for F1, the writer neither adds nor edits one, a validator does not audit one,
  and a red doc-test (`test src/x.rs - x::f (line 3) ... FAILED`, under `Doc-tests`) is the
  code's to fix.
- **No result cache, but a build decided by modification time.** `cargo test` runs the tests
  every time; it rebuilds a file only when the file is newer than the last build. A file put
  back with its old time — the copy moved back with `mv`, or `cp -p` — is not rebuilt: the
  run executes the binary of the inverted file, and is red. Restore with a plain copy, or
  `touch` the file: a `Compiling <crate>` line comes before a run that rebuilt.
- **Timing** — `finished in …s`, on the `test result` line, is the time the tests of that
  binary took together, on parallel threads, the build left out. The stable toolchain prints
  no time per test: a selection whose total is under the speed budget has every test under
  it, and where it is not, the slow one is found by running tests alone with `--exact`.
- **Exit code** — 101 for a failed test, and 101 for a build that failed. A binary that did
  not build has an `error` and no `running` line.
- **Flags** that may be added to the profile's commands: `--lib`, `--no-fail-fast` and, after
  `--`, `--exact`, `--list`, `--show-output`. They change what is selected or printed, never
  how a test runs. `--test-threads=1` does change it — one test at a time, in the order of
  their names — and is used only where the profile's command has it.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S1** — one test module per source file: extend the one the file has. Where the suite
  keeps a file's tests in a file of their own — `#[cfg(test)] mod tests;` in the source, the
  tests in `<source name>/tests.rs` — follow it; elsewhere the module is inline.
- **S2** — the module the suite's existing tests have: `#[cfg(test)] mod tests`, opened with
  `use super::*;`, which sees the private items of its parent; `#[test]` functions; the
  standard `assert!`, `assert_eq!`, `assert_ne!` and `matches!`, or the assertion crate the
  suite already imports. An async test only with the attribute the suite already uses
  (`#[tokio::test]`). The module is written as `rustfmt` formats it; F1 says when the
  formatter itself may run. Where `rustfmt` is not installed, the module is laid out by hand as
  it would format it, before the batch's green run. A validator does not audit formatting.
- **N1** — the group is the module, `<source module>::tests`. A test's name, in `snake_case`,
  carries the unit, what it does and the condition; where the file holds several units, the
  unit's name comes first, or names a nested `mod` where the existing tests do so.
- **S5, F5** — the tests of a binary share one process and run on parallel threads, in no
  fixed order. A `static` with interior mutability, the process environment and the working
  directory belong to all of them at once: a test that changes one races the others.
  `std::env::set_var` is `unsafe` from edition 2024 on for that reason.
- **I2** — `std::fs`, `std::env::temp_dir()`, the `tempfile` crate and `TcpListener::bind`
  are the real filesystem and a real socket. A unit that reads takes an `impl Read` or a
  `&str`, and the test hands it a `Cursor` or a literal; one that calls out takes a trait.
- **I3** — a unit binds to its collaborators when it is built, so a double passed to its
  constructor is in place. Nothing runs before `main`: a `static` initialized lazily
  (`LazyLock`, `OnceLock`, `lazy_static!`) takes its value the first time any test of the
  binary touches it and keeps it for every test after. No test sets it or puts it back, and
  setting the variable it reads is too late whenever another test got there first. A behavior
  that depends on one is tested at the value it has under the profile's commands — its
  default, when they set nothing — and the checklist notes it. The read itself is tested
  through the function the initializer calls, when that function takes the raw value as an
  argument — a behavior V2 asks for, private or not; read inline in the initializer, it has
  no test: list it as not covered (V2). This is I3's case, not I8's: no `not unit-testable`
  row and no `no seam` line.
- **I4** — an answer that can be consumed only once is an iterator, a reader, a channel's
  receiver, a value moved out with `take()`. The compiler refuses to give one to two calls; a
  fake does it through a `RefCell<Option<…>>`, an `Rc` or a `Mutex`. Build the answer per
  call. A fake is fresh when the test builds it.
- **I6** — a double is a small struct that implements the trait the unit holds, or a function
  or a closure of the type it takes: the compiler holds it to the collaborator's shape, so I6
  has no subject there. It records a call through a `Cell` or a `RefCell` — a `Mutex` where
  the trait asks for `Send + Sync` — shared with the test through an `Rc` or an `Arc` when the
  unit takes ownership of the double. A generated mock only where the suite's tests already
  use one.
- **V1** — the module reaches the private items of its parent. Assert through the public
  behavior all the same, and call a private function only where it is the one way to a
  behavior V2 asks for.
- **V2** — the wrong type is not a boundary: the compiler refuses it. The absent value is
  `None`, and the empty one an empty slice, `String` or `Vec`. An accidental result is a
  panic raised from inside the unit: an index out of range, an `unwrap()` on `None`, an
  arithmetic overflow — which panics in a test build and wraps in a release one. An error
  path is asserted by which error it is: `matches!(result, Err(EstimateError::WeightNotPositive))`, or
  `assert_eq!` where the error type already has `PartialEq` and `Debug` — never by adding a
  `derive` (F1). A panic the unit raises on purpose is `#[should_panic(expected = "…")]`.
  The text an error type's `Display` gives is the error's text V2 speaks of.
- **V3** — `SystemTime::now()` and `Instant::now()` called by the unit are the real clock, and
  the standard library has nothing that stands in for them: the unit has to hold its clock —
  a trait, a `fn() -> SystemTime`. Under tokio, a test with
  `#[tokio::test(start_paused = true)]` controls tokio's own clock (`tokio::time::sleep`,
  `tokio::time::Instant`), where the suite's tokio has the `test-util` feature; `std::time`
  still moves by itself.
- **V4** — a thread the unit starts is joined, and a task awaited. An `assert!` that fails in
  a thread nobody joins, or in a task nobody awaits, is lost in a green run: a test fails
  only by panicking on its own thread.
- **P1** — a double that never answers hangs the test for good. libtest has no time limit: it
  prints `test … has been running for over 60 seconds` and goes on waiting.
- **C1** — a value's `Drop` runs when the test ends, failed or not, the last local declared
  first. A guard bound to a name (`let _guard = …`) lives to the end of the test; bound to
  `_`, it is dropped on the spot.
- **F1** — the test module is test code: the item marked `#[cfg(test)]` — its attribute, its
  braces and what is between them — a file it declares, and the blank line that sets it
  apart from the item above. Every other line of the source file is production for F1,
  whether or not it ships: the imports at its top, a `derive`, an item's visibility, and a
  `#[cfg(test)]` item outside the module, which is how a seam for the tests would be opened
  (RS-10). The writer edits the module and no other line, and never the manifest:
  a crate the tests would need that `[dev-dependencies]` lacks is not used. A formatter
  rewrites whole files, production lines included, and `rustfmt` rewrites too every file the
  one it is given declares with `mod <name>;`: it may run on the source file only when no line
  outside the module and no other file changed — read the diff, and undo the run when one did;
  `cargo fmt`, which rewrites every file of the package, does not run.
- **F3** — a skipped test is `#[ignore]`, with a reason or without, or a `#[cfg(…)]` that
  leaves it out of the profile's command. A function of the module with no `#[test]` never
  runs: the count shows it, and the compiler warns that it is never used. A test asserts only
  by reaching `assert!`, `assert_eq!`, `assert_ne!` or `panic!`, itself or through a helper:
  a comparison whose result is dropped asserts nothing, and neither does a test that returns
  `Result` and only uses `?`. An `unwrap()` or an `expect()` on the way to the value is a
  guard, not the assertion of the result the test's name states.
- **F6** — libtest is the one runner, and an assertion, mocking or parametrizing crate runs on
  it: one imported beside what the suite uses — any, in a suite on the standard library alone
  — is the suite's style (S2, RS-9), never an F6 finding. F6 is a harness that takes the place
  of `#[test]` functions (`harness = false`).
- **E4** — red at the assertion is `test <path> ... FAILED` and, under `failures:`, a
  `panicked at <file>:<line>:<column>` whose line is the test's own `assert…!`, followed by
  `assertion … failed` or by the assertion's own message. The file is the source file, so its
  name does not tell test from production: the line does, inside the test module or not. Not
  the red run: an `error[E…]` with `could not compile` and no `running` line; a
  `panicked at` on a production line, or with `` called `Result::unwrap()` on an `Err` value ``;
  `Error: …` from a test that returns `Result`. To invert, change the expected value, or
  swap `assert!(x)` for `assert!(!x)` and `assert_eq!` for `assert_ne!`; for an expected
  error, another variant in `matches!`; for `#[should_panic(expected = "…")]`, another text.
  Such a test is red at its assertion with `note: panic did not contain expected string` —
  or `note: test did not panic as expected` — although the `panicked at` above it names the
  unit's own line: for a `#[should_panic]` test, that note is the assertion.
  The inverted file still has to compile — an unused import or variable is only a warning,
  unless the crate denies warnings — and the restored one needs a new modification time
  ("Toolchain conventions"). The copy of the green file is the whole file that holds the
  module: the source file, or its `tests.rs`.

## Seams and doubles

- A seam is one of:
  - a trait object or a generic parameter the unit receives — `Box<dyn Trait>`, `&dyn Trait`,
    `impl Trait`, `T: Trait` — as an argument, a constructor parameter or a field (I5);
  - a function or a closure the unit receives: `fn(&mut [u8])`, `impl Fn() -> SystemTime`;
  - an item the source file already switches under `#[cfg(test)]` — never one added for the
    test (F1);
  - tokio's clock, in a test started paused (V3);
  - the process environment and the working directory, only where the tests of the binary do
    not run side by side: the profile's command has `--test-threads=1`, or the suite's
    existing tests take one lock around them.
- **No seam** is the common case here, since nothing replaces a function or a type at link
  time and no test assigns a `static`: the unit builds the boundary dependency itself —
  `File::open`, `OpenOptions::new()`, `TcpStream::connect`, a database connection — or calls
  a function that reaches the boundary — `std::fs::read_to_string`, `SystemTime::now()`,
  `Instant::now()`, `std::env::var` where the tests run side by side, for the values the
  profile's commands do not give it — the behavior at the value they give is tested, and the
  others are listed as not covered, as I3 says of a value read lazily — or holds a concrete
  type of the codebase that reaches the boundary, where a trait would stand (I8). Pointing
  the real dependency somewhere harmless — a temporary directory, a local listener, an
  in-memory database on the real driver — is not a seam: the real thing still runs.

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| RS-1 | CRITICAL (I3) | a lazily initialized value steered from a test | `std::env::set_var` or `remove_var` in a test, for a variable that a `LazyLock`, a `OnceLock` or a `lazy_static!` reads |
| RS-2 | CRITICAL (I4) | one single-use answer handed to several calls | a fake that keeps one iterator, reader or receiver behind a `RefCell`, an `Rc` or a `Mutex` and gives it to every call; a value cloned for every call is not this |
| RS-3 | CRITICAL (P1) | a fixed wait | `std::thread::sleep` in a test; `tokio::time::sleep` in a test whose clock is not paused |
| RS-4 | CRITICAL (I2) | the real filesystem or a real socket | `std::fs::…`, `File::…`, `std::env::temp_dir()`, `tempfile::…` or `TcpListener::bind` in a unit test |
| RS-5 | CRITICAL (F5) | state shared between tests | a `static` with interior mutability, or a `static mut`, that a test changes; `std::env::set_var`, `remove_var` or `set_current_dir` in a test, unless the profile's command runs the tests one at a time or the test holds the one lock the suite's existing tests take around them |
| RS-6 | CRITICAL (F3) | a check that asserts nothing | the result the test's name states reaching no `assert…!` and no `panic!`: a comparison bound to `_` or dropped, a test that returns `Result` and only uses `?`. An `unwrap()` above it is not that assertion |
| RS-7 | MAJOR (V4) | an assertion made where the test does not wait | `assert…!` inside `std::thread::spawn` or `tokio::spawn` whose handle the test neither joins nor awaits |
| RS-8 | MAJOR (V2) | an expected failure any failure satisfies | `assert!(result.is_err())` and nothing more, where the unit returns errors a caller tells apart; `#[should_panic]` with no `expected` |
| RS-9 | MAJOR (S2) | two assertion styles in one suite | an assertion, mocking or parametrizing crate imported in a suite whose tests use the standard macros and write their doubles by hand, or the reverse |
| RS-10 | CRITICAL (F1) | production changed for a test | in the commit or diff that adds the tests, a changed line outside the test module: a `derive` added, a visibility widened, a `#[cfg(test)]` item or a constructor "for tests"; a `mod tests` with no `#[cfg(test)]`, which ships |

## Canonical example

A unit that receives a client and a clock through its constructor, as trait objects. The
names are illustrative: write the test with the suite's own. A rule id in a comment is for
the reader of this file: leave it out of the project's test.

```rust
// The last item of the source file. Every line above it is production code and stays as it is
#[cfg(test)]
mod tests {
    use super::*;
    use std::time::UNIX_EPOCH;

    // The collaborator's own shape: the compiler refuses a method the trait does not have (I6)
    struct FakeRates(Result<i64, String>);

    impl Rates for FakeRates {
        fn rate_for(&self, _region: &str) -> Result<i64, String> {
            self.0.clone()
        }
    }

    struct FixedClock(SystemTime);

    impl Clock for FixedClock {
        fn now(&self) -> SystemTime {
            self.0
        }
    }

    fn estimator(rates: FakeRates) -> Estimator {
        let now = UNIX_EPOCH + Duration::from_secs(1_772_442_000);
        Estimator::new(Box::new(rates), Box::new(FixedClock(now)))
    }

    #[test]
    fn estimate_charges_the_region_rate_for_each_kilogram() {
        let estimate = estimator(FakeRates(Ok(750))).estimate("north", 2).unwrap();

        assert_eq!(estimate.cents, 1500);
    }

    #[test]
    fn estimate_is_valid_for_a_day_from_now() {
        let estimate = estimator(FakeRates(Ok(750))).estimate("north", 2).unwrap();

        // Written out, not added up the way the unit adds it (V5)
        assert_eq!(
            estimate.valid_until,
            UNIX_EPOCH + Duration::from_secs(1_772_528_400)
        );
    }

    #[test]
    fn estimate_refuses_a_weight_that_is_not_positive() {
        let result = estimator(FakeRates(Ok(750))).estimate("north", 0);

        // The error has no `PartialEq`: told apart by its variant, never by a derive added to it (F1)
        assert!(
            matches!(result, Err(EstimateError::WeightNotPositive)),
            "got {result:?}"
        );
    }
}
```
