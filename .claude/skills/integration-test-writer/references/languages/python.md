# Python — Integration Tests

> The language file of `references/integration-rules.md` for suites written in Python. It states
> those rules in the language's idiom and binds like them. The project's environment, helpers,
> data policy and commands still come from its `GATES.md`.

## Detection

- A Python manifest owns the suite's sources — `pyproject.toml`, `setup.cfg`, `setup.py` or a
  requirements file — and its test files are `.py`.
- The runner is the one the repository shows in use: its configuration (`pytest.ini`,
  `pytest.toml`, a pytest table of `pyproject.toml`, a pytest section of `tox.ini` or
  `setup.cfg`), a `conftest.py`, the manifest or task entry that runs the tests, and what an
  existing test of the suite imports.

## Toolchain conventions

- **The toolchain fixes nothing.** Each project chooses its runner and where its tests live:
  the suite shows in a runner config, a `conftest.py`, a manifest entry or an existing test, or
  the harness is not declared.
- **Names, once pytest is the runner in use:** where its configuration sets no pattern, a test
  file is `test_*.py` or `*_test.py`, and a test is a function named `test*`, at module level or
  in a class named `Test*` that has no `__init__` (pytest warns about one that has); a
  `unittest.TestCase` subclass is collected whatever its name. A function or a class named
  otherwise is not collected, and no line of the run says so. A file named otherwise runs when
  the command names it by its path and is left out of a run of its folder: a green selection
  does not show that the suite holds the file — the whole suite's count, grown by what was
  written, does.
- **One selection** is a test file or, narrower, one test by its node id: `<file>::<test>`, or
  `<file>::<Class>::<test>`. The node id of a parametrized test selects all of its cases.
- **The count** is the last line of the run — passed, failed, skipped, errors, deselected —
  never inferred from the exit code alone. Each case of a parametrized test is one test — in the
  count, in the size of a batch, and in the checklist, where each case has a row of its own,
  titled with the test's name and the case's id. A selection that matched nothing is not green
  here: a node id or a path that names nothing ends with exit code 4 and `ERROR: not found`; a
  file or a filter that holds no test, with exit code 5 — `no tests ran`, or every test
  `deselected`.
- **Reporter flags** may be added to the profile's commands — `-v`, `-vv`, `-rA`, `--tb`, `-s`:
  they change what is printed, not what runs.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S2** — the suite's style, as its existing tests show: functions with fixtures and a bare
  `assert`, or `unittest.TestCase` classes. Import helpers the way the existing tests do, never
  by editing `sys.path` in a test file.
- **N1** — the group is the test module, or a `Test…` class where the suite's tests use classes;
  it names the endpoint in its docstring or its name. A test function's name says what the
  endpoint does and under which condition.
- **S6** — the environment is a fixture of the scope the profile names (`module`, `session`),
  in a `conftest.py` or in the test file: opened before its `yield`, closed after it. What
  follows the `yield` runs when tests fail; it does not run when what precedes it raised.
- **D3** — the guaranteed block is `try` / `finally` inside the test, or a **function-scoped**
  fixture that creates the record before its `yield` and removes it after. A fixture of a wider
  scope is a suite-level hook (F3). A fixture that creates two records leaves the first behind
  when creating the second fails: one record per fixture, or a `try` / `finally` inside it.
- **D4** — `except …: pass` and `contextlib.suppress` around a removal are never acceptable. A
  removal that fails in a fixture's teardown is not silent: the run reports an `ERROR` beside
  the test's own result.
- **D5** — fixtures are torn down in the reverse of the order they were set up: a fixture that
  creates a child record requests the fixture of its parent, and is removed first.
- **F1** — the language keeps no test module inside a source file: any change to a source file
  is a change to production.
- **F5** — a skipped test is `pytest.mark.skip`, `skipif`, `xfail`, a call to `pytest.skip`, or
  `unittest.skip`. An `assert` is the assertion: a comparison on a line of its own asserts
  nothing.
- **E5** — red at the assertion is a `FAILED` test whose failure block ends in
  `<file>:<line>: AssertionError`. The summary's `FAILED` line may be cut before its reason:
  read the block, from a file when the run is long. An `ERROR` line is a fixture that broke, at
  setup or at teardown, and `Interrupted: … during collection` is a file that did not load:
  neither is the red run. Where the environment does not outlive the
  run, the temporary line that reads it goes after the `yield` of a temporary fixture in the
  test file — of the environment's scope, requesting the environment's fixture, and declared
  `autouse=True` since no test requests it — which runs
  before the environment closes and leaves a shared `conftest.py` as it is. The runner captures
  what a test prints: read that line with `-s`, or make it raise.

## Seams and doubles

Nothing of the project is replaced (F6): no `monkeypatch` and no `patch` on a module of the
project — a handler, a repository, a session. The one double allowed is a third party's API, at
its boundary.

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| PY-1 | CRITICAL (D3) | removal placed after the assertions, outside a guaranteed block | a delete call as the test's last statements, with no `finally` and no function-scoped fixture around it |
| PY-2 | CRITICAL (D4) | a removal failure swallowed | `except …: pass`, or `contextlib.suppress`, around a removal |
| PY-3 | CRITICAL (D3) | a test's records created and removed by a fixture of a wider scope | a fixture with `scope="class"`, `"module"` or `"session"` that inserts records the tests use, removed only after its `yield` |
| PY-4 | MAJOR (S2) | two test styles in one suite | `unittest.TestCase` classes in a suite whose tests are functions with fixtures, or the reverse |

## Entry point, environment, cleanup and counter

- **Entry point** — what the suite's existing tests use: the framework's test client over the
  app object, an in-process client, or a base URL.
- **Environment** — opened and closed by a fixture, through the profile's helpers (S6). A run
  that hangs at the end left a handle open (E4).
- **Guaranteed cleanup** — `try: … finally: …` inside the test, or a function-scoped fixture,
  with every removal attempted and the failures reported after all of them ran (D3, D4).
- **Query counter** — the profile's `<counter>` wraps a call and returns how many statements it
  issued, their text, and the call's result. Use it in the form the profile declares: a
  function that takes the call, or a context manager around it.

## Canonical example

The query-growth test (`integration-rules.md`, "Query growth"), with an in-process client. Its
client and fixture names are illustrative: write them with the suite's own. The rule ids in its
comments are for the reader of this file: leave them out of the project's test. `count_queries`
stands for `<counter>`, and `insert_customer`/`delete_customer` and `insert_order`/`delete_order`
for the suite's own seed and cleanup helpers. The seed helpers insert directly and return the id
(Q8); the cleanup helpers remove child rows first (D5) and raise when they removed nothing.
`remove_all` is the test file's own helper: it attempts every removal and then raises naming
what was left (D4).

```python
from functools import partial


def test_does_not_grow_the_number_of_queries_with_the_number_of_orders(client, db, auth_headers):
    customer_ids = []
    order_ids = []

    def list_orders():
        return client.get("/orders", headers=auth_headers)

    try:
        customer_ids.append(insert_customer(db))
        order_ids.append(insert_order(db, customer_id=customer_ids[0]))
        # Unmeasured call with one record in place: caches that load per record fill here (Q6)
        list_orders()
        one = count_queries(db, list_orders)

        # A distinct customer per order: a per-customer N+1 hides behind a shared one (Q7)
        for _ in range(4):
            customer_id = insert_customer(db)
            customer_ids.append(customer_id)
            order_ids.append(insert_order(db, customer_id=customer_id))
        list_orders()
        five = count_queries(db, list_orders)

        assert one.result.status_code == 200
        assert five.result.status_code == 200
        assert len(five.result.json()["items"]) == len(one.result.json()["items"]) + 4
        # Both lists go in the message: two numbers alone would not show the repeated one (Q5)
        assert five.count == one.count, f"one: {one.queries}\nfive: {five.queries}"
    finally:
        # partial binds each id now; a lambda here would see only the last id of its list
        remove_all(
            [partial(delete_order, db, order_id) for order_id in order_ids]
            + [partial(delete_customer, db, customer_id) for customer_id in customer_ids]
        )


# Every removal is attempted; a failure is reported only after all of them ran (D4)
def remove_all(removals):
    left_behind = []
    for remove in removals:
        try:
            remove()
        except Exception as error:
            left_behind.append(str(error))
    if left_behind:
        raise RuntimeError(f"left behind: {'; '.join(left_behind)}")
```
