# Rust — Integration Tests

> The language file of `references/integration-rules.md` for suites written in Rust. It states
> those rules in the language's idiom and binds like them. The project's environment, helpers,
> data policy and commands still come from its `GATES.md`.

## Detection

- A `Cargo.toml` owns the suite's sources, and its tests are functions marked `#[test]`, or
  with the attribute of the suite's async runtime (`#[tokio::test]`).
- The runner is `cargo test`, the toolchain's own, which builds the tests on libtest. An
  assertion crate a test imports is the suite's style (S2), not another runner.

## Toolchain conventions

- **The toolchain fixes where a test crate lives and how it runs, not what the suite is.**
  Every file directly in `tests/`, at the package's root, is a crate of its own: built into a
  test binary, linked against the package's library, seeing its public items only.
  `cargo test --test <file stem>` runs one, and `cargo test --test '*'` all of them. What the
  files share is a folder — `tests/support/mod.rs`, brought in with `mod support;` — because
  a file directly in `tests/` is built as one more test binary. A package with no library has
  no item a file of `tests/` can call: what it reaches is the built executable, whose path
  `env!("CARGO_BIN_EXE_<name>")` gives — a server the harness starts, or a command it runs.
  The convention does not say that those files are the
  integration suite, nor what its entry point and its environment are: the repository has to
  show them, or the harness is not declared.
- **One selection** is a test binary narrowed by a name filter:
  `cargo test --test <file stem> <filter>`. The filter is a substring of the test's name:
  `list_orders` also runs `list_orders_by_customer`. One test is
  `cargo test --test <file stem> -- --exact <name>`. A batch's selection is its file,
  `cargo test --test <file stem>`.
- **Count** — each test binary prints `running N tests`, a line per test, and
  `test result: … N passed; N failed; N ignored; … N filtered out`. `cargo test` with no
  target flag runs the library's unit tests first and stops there when one fails;
  `--no-fail-fast` runs every binary. libtest has no subtests: a loop over cases inside one
  test is one test, which stops at the first case that fails. `-- --list` prints the tests a
  selection holds without running them. A filter that matched nothing is green here:
  `running 0 tests`, exit code 0.
- **No result cache, but a build decided by modification time.** `cargo test` runs the tests
  every time; it rebuilds a file only when the file is newer than the last build. A file put
  back with its old time — the copy moved back with `mv`, or `cp -p` — is not rebuilt: the
  run executes the binary of the inverted file, and is red. Restore with a plain copy, or
  `touch` the file: a `Compiling <crate>` line comes before a run that rebuilt.
- **Exit code** — 101 for a failed test, and 101 for a build that failed. A binary that did
  not build has an `error` and no `running` line.
- **Flags** that may be added to the profile's commands: `--test <file stem>`,
  `--no-fail-fast` and, after `--`, `--exact`, `--list`, `--show-output`. `--test-threads=1`
  changes how the tests run — one at a time, in the order of their names — and is used only
  where the profile's command has it.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S2** — what the suite's existing files have: the `mod` line that brings in the shared
  harness, the standard `assert!`, `assert_eq!` and `assert_ne!`, or the assertion crate the
  suite already imports. A helper of the test file that asserts carries `#[track_caller]`: a
  failure is then reported at the line of the test that called it. A file of `tests/` is all
  test code, written as `rustfmt` formats it: the formatter may run on the writer's own file,
  and on no other — `rustfmt` rewrites too every file the one it is given brings in with
  `mod` (`mod support;` is the shared harness): read the diff, and undo what it changed there.
  Where `rustfmt` is not installed, the file is laid out by hand as it would format it. A
  validator does not audit formatting.
- **N1** — the group is the test file, named for the resource. A test's name, in
  `snake_case`, says what the endpoint does and under which condition.
- **S5** — the tests of a file run on parallel threads, in no fixed order, and each file is a
  process of its own. A test that owns its environment is alone in it; tests that share one
  see each other's records while they run (V4, D8).
- **S6** — libtest has no hook that runs before the first test or after the last. The
  environment is opened by a helper each test calls, and closed when the value it returns is
  dropped — at the end of the test, failed or not. One kept in a `static` (`LazyLock`,
  `OnceLock`) is opened once for the binary and never dropped: nothing closes it. Under
  `#[tokio::test]` each test has a runtime of its own, and what was spawned on it ends with
  it: a pool, a client or a worker kept in a `static` by the first test that used it is dead
  for the next — a test that passes alone and fails beside another. Open the environment as
  the profile's helpers do, per test, and never move one into a `static`.
- **D3** — the guaranteed block is a guard: a value whose `Drop` removes the record, in place
  as soon as the record exists — the profile's guard where it declares one, a small type the
  test file declares otherwise — or `std::panic::catch_unwind(AssertUnwindSafe(|| …))`
  around the assertions — the wrapper is needed for any handle with interior mutability, a
  database connection among them — with the removal after it and `resume_unwind` last. A guard of the file's own, where the profile
  declares one, is judged by what it does (D3 to D6), never as a finding of its own. A removal
  placed after the assertions is skipped by the first `assert!` that fails. A guard bound to
  `_` from its constructor is dropped on the spot: `let _ = Cleanup::new(&db)` removes the
  record before the request is made, and `let _guard = Cleanup::new(&db)` keeps it;
  `let _ = guard`, on a guard already bound to a name, does nothing, and `drop(guard)` removes
  early.
- **D4** — a removal helper returns a `Result`, and a call that drops it swallows the
  failure: `let _ = remove(…)`, `.ok()`, `drop(…)`, an `if let Err(_) = … {}` with nothing in
  it, a `Drop` that ignores it. A guard attempts every removal, collects the failures and
  surfaces them at the end — with a panic only when the thread is not already panicking
  (`std::thread::panicking()`), printing them otherwise: a panic in a `Drop` that runs while
  the test is failing aborts the whole binary, and the results of its other tests are lost.
- **D5** — locals are dropped the last one declared first: a parent's guard declared when the
  parent is created and the child's when the child is, and the child goes first. A guard that
  holds several records removes them in the order its `Drop` is written.
- **V5** — the body is parsed into a `serde_json::Value`, or into a struct the test file
  declares, and compared with a value the test writes out (`json!`). Deserialized into a type
  of the product, or compared with what the product's own serializer or query returns, it is
  the tautology on the side of the actual value.
- **F1** — a file of `tests/` is test code: it never ships. The writer creates and edits its
  own files there, and neither the manifest nor a file the suite shares (`tests/support/`).
- **F5** — a skipped test is `#[ignore]`, with a reason or without, or a `#[cfg(…)]` that
  leaves it out of the profile's command; a function with no `#[test]` never runs. A test
  asserts only by reaching `assert…!` or `panic!`, itself or through a helper.
- **E4** — the test binary exits when its tests return, whatever thread, connection or child
  process is left: the run does not hang there. What holds it is a test that joins a thread
  which never ends or awaits an answer that never comes — libtest has no time limit, prints
  `test … has been running for over 60 seconds` and waits on — and a child process the suite
  left running, when the command's output goes through a pipe (`| tail`): the pipe stays
  open until the child ends. Redirect to a file (E3).
- **E5** — red at the assertion is `test <name> ... FAILED` and, under `failures:`, a
  `panicked at tests/<file>.rs:<line>:<column>` at the test's own `assert…!` — or at the
  test's call of a helper marked `#[track_caller]` — followed by `assertion … failed`. Not
  the red run: an `error[E…]` with `could not compile` and no `running` line; a
  `panicked at` inside the harness or the product; and an abort —
  `panic in a destructor during cleanup`, `SIGABRT`, no `test result` line — which is a guard
  that panicked while the test was failing (D4). The inverted file still has to compile, and
  the restored one needs a new modification time ("Toolchain conventions"). Where the
  environment is dropped with the test, the temporary read of it is a guard the test file
  declares for that run, whose `Drop` prints what the environment holds: declared right after
  the environment and before the cleanup guard, it is dropped after the removals and before
  the environment closes. A failed test's output carries the line, under
  `---- <test> stdout ----`.

## Seams and doubles

F6 applies as written; the language adds nothing to it.

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| RS-1 | CRITICAL (D3) | removal placed after the assertions, outside a guaranteed block | a removal call as the test's last statements, in no guard's `Drop` and after no `catch_unwind`: any `assert…!` that fails above it skips it |
| RS-2 | CRITICAL (D4) | a removal failure swallowed | a removal whose `Result` is dropped: `let _ =`, `.ok()`, `drop(…)`, an empty `if let Err(_)`, a `Drop` that ignores it |
| RS-3 | CRITICAL (D3) | a test's records created once for the binary | records inserted in the initializer of a `static` (`LazyLock`, `OnceLock`, `lazy_static!`) that tests use: a static is never dropped, so nothing removes them |
| RS-4 | CRITICAL (D4) | a guard that panics while the test is failing | `panic!`, `unwrap()`, `expect()` or `assert…!` in a `Drop` of the test file, with no `std::thread::panicking()` check before it |
| RS-5 | MAJOR (S6) | an environment that is never closed | the environment kept in a `static`, where the profile's helpers close it when it is dropped |
| RS-6 | MAJOR (S2) | two assertion styles in one suite | an assertion crate imported in a suite whose tests use the standard macros, or the reverse |

## Entry point, environment, cleanup and counter

- **Entry point** — what the suite's existing tests use: the application's handler called in
  the test's own process, the test client of the project's web framework, a server the
  harness starts, or a base URL.
- **Environment** — opened and closed as S6 says, through the profile's helpers.
- **Guaranteed cleanup** — a guard in place when the record is created, which attempts every
  removal and reports what was left (D3, D4).
- **Query counter** — the profile's `<counter>` wraps a call and returns how many statements
  it issued and their text, with what the call returned. The tests of a file run side by
  side: a counter that observes a connection other tests are using counts their statements
  too. The growth test then needs an environment of its own, or the profile's command has to
  run the file with `--test-threads=1`.

## Canonical example

The query-growth test (`integration-rules.md`, "Query growth"), with the handler called in
the test's process and a guard the test file declares. Its helper names are illustrative:
write them with the suite's own, and use the profile's guard where it declares one. The rule
ids in its comments are for the reader of this file: leave them out of the project's test.
`count_queries` stands for `<counter>`, and `insert_customer`/`delete_customer` and
`insert_order`/`delete_order` for the suite's own seed and removal helpers. The seed helpers
insert directly and return the id (Q8); the removal helpers return an error when they removed
nothing.

```rust
/// Removes what the test created when it is dropped, the test passed or failed (D3)
struct Created<'a> {
    db: &'a Db,
    orders: Vec<i64>,
    customers: Vec<i64>,
}

impl Drop for Created<'_> {
    fn drop(&mut self) {
        // Orders before the customers they belong to (D5); every removal attempted (D4)
        let mut left = Vec::new();
        for id in self.orders.drain(..) {
            left.extend(delete_order(self.db, id).err());
        }
        for id in self.customers.drain(..) {
            left.extend(delete_customer(self.db, id).err());
        }
        if left.is_empty() {
            return;
        }
        // A failure is never dropped (D4), and never a panic while the test is already
        // failing: that would abort the whole test binary
        if std::thread::panicking() {
            eprintln!("left behind: {left:?}");
        } else {
            panic!("left behind: {left:?}");
        }
    }
}

#[test]
fn list_orders_does_not_grow_the_number_of_queries_with_the_number_of_orders() {
    let environment = open_environment();
    let mut created = Created {
        db: &environment.db,
        orders: Vec::new(),
        customers: Vec::new(),
    };
    // One customer and one order of its own, each registered as soon as it exists
    let mut seed = || {
        let customer_id = insert_customer(&environment.db);
        created.customers.push(customer_id);
        let order_id = insert_order(&environment.db, customer_id);
        created.orders.push(order_id);
    };
    let list = || get_orders(&environment);

    seed();
    // Unmeasured call with one record in place: caches that load per record fill here (Q6)
    list();
    let (one, first) = count_queries(&environment.db, list);

    // A distinct customer per order: a per-customer N+1 hides behind a shared one (Q7)
    for _ in 0..4 {
        seed();
    }
    list();
    let (five, second) = count_queries(&environment.db, list);

    assert_eq!((first.status, second.status), (200, 200));
    assert_eq!(second.items.len(), first.items.len() + 4);
    // The statements go in the message: two numbers alone would not show the repeated one (Q5)
    assert_eq!(
        five.count, one.count,
        "one: {:#?}\nfive: {:#?}",
        one.queries, five.queries
    );
}
```
