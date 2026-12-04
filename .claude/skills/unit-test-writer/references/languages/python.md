# Python — Unit Tests

> The language file of `references/unit-rules.md` for suites written in Python. It states those
> rules in the language's idiom and binds like them. The project's runner, commands and own
> rules still come from its `GATES.md`.

## Detection

- A Python manifest owns the suite's sources — `pyproject.toml`, `setup.cfg`, `setup.py` or a
  requirements file — and its test files are `.py`.
- The runner is the one the repository shows in use: its configuration (`pytest.ini`,
  `pytest.toml`, a pytest table of `pyproject.toml`, a pytest section of `tox.ini` or
  `setup.cfg`), a `conftest.py`, the manifest or task entry that runs the tests, and what an
  existing test of the suite imports. Functions that take fixtures run on pytest;
  `unittest.TestCase` classes run on `unittest`, and on pytest too — the command says which.

## Toolchain conventions

- **The toolchain fixes nothing.** The language has more than one runner, and each project
  chooses where its tests live. A runner that is merely installed reveals nothing, and neither
  does the `unittest` module of the standard library: the suite shows in a runner config, a
  `conftest.py`, a manifest entry or an existing test, or the profile is not declared.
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
- **Count** — the last line of the run: passed, failed, skipped, errors, deselected. Each case
  of a parametrized test is one test — in the count, in the size of a batch, and in the
  checklist, where each case has a row of its own, titled with the test's name and the case's
  id: the form "one row per behavior" takes for a parametrized test. A selection that matched
  nothing is not green here: a node id or a path that names nothing ends with exit code 4 and
  `ERROR: not found`; a file or a filter that holds no test, with exit code 5 — `no tests ran`,
  or every test `deselected`.
- **Timing** — `--durations=0 -vv` lists every test's time, split into setup, call and teardown;
  without `-vv`, those under 0.005 s are hidden. The seconds on the last line are the whole
  session, collection and imports included: not the tests' time. For the whole suite's line
  they are enough, named as what they are.
- **Reporter flags** may be added to the profile's commands — `-v`, `-vv`, `-rA`, `--tb`,
  `--durations`: they change what is printed, not what runs.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S2** — the suite's style, as its existing tests show: functions with fixtures and a bare
  `assert`, or `unittest.TestCase` classes. Import the unit by the package path the existing
  tests use, never by editing `sys.path` in a test file. `pytest.mark.parametrize` writes one
  behavior over several inputs (S4): rows that differ only in input and expected value are one
  behavior, and a table that mixes a success row with an error row is two tests.
- **N1** — the group is the test module, or a `Test…` class per unit where the suite's tests use
  classes. A test function's name carries the unit, what it does and the condition:
  `test_<unit>_<what it does>_<condition>`; a parametrized test carries each case's condition in
  its id.
- **I2** — `tmp_path`, `tmp_path_factory`, `tmpdir` and `tempfile` are the real filesystem,
  however tidy. A unit that reads or writes a file is handed an in-memory stream — `io.StringIO`,
  `io.BytesIO` — through its seam.
- **I3** — a module binds its dependencies when it is imported, and the session keeps the loaded
  module. Two consequences:
  - a name the unit took with `from x import y` is the unit's own from then on. The double goes
    on **the unit's module** — `monkeypatch.setattr(unit_module, "y", double)` — not on `x`. A
    unit that does `import x` and calls `x.y()` looks `y` up when it runs: either place works;
  - a value the unit computes while its module loads — a module constant read from the
    environment — is fixed by the first import of the session, which the test file's own
    top-level import causes during collection, before any fixture runs. Setting the variable in
    a test or a fixture is too late. In every test whose assertion depends on the value, set the
    module's attribute with `monkeypatch.setattr`. The read itself is a behavior of the target —
    its default and one set value each get a test (V2). For those, set the variable inside
    `monkeypatch.context()` and, there, run the module's code into a module of its own —
    `spec = importlib.util.find_spec(name)`, `fresh = importlib.util.module_from_spec(spec)`,
    `spec.loader.exec_module(fresh)` — then assert on `fresh`: the session's module is
    untouched, and nothing has to be put back. Do not reload the unit's module for it.
    `importlib.reload` rebuilds the module's classes for every test file of the session — one
    that took a class by name no longer catches the unit's own exception with `pytest.raises`,
    and sees two equal dataclasses as unequal, in tests that pass when run alone — and it has
    to be undone by a second reload, which a failed assertion skips and which, written where
    `monkeypatch` has not yet put the variable back, keeps the test's value.

  A unit that receives its collaborators as arguments and reads nothing while loading binds to
  nothing at import: I3 has no subject there.
- **I4** — an answer that can be consumed only once is a generator, an iterator, an open stream
  or a coroutine object. A double's `return_value` is one object for every call: the second
  reader of a generator reads nothing, silently, and the second `await` of a coroutine raises.
  Build the answer per call, with a `side_effect` function or an `AsyncMock`. A plain value
  answers every call. A double is fresh when the test, or a function-scoped fixture, builds it.
- **I6** — a bare `Mock()` answers any attribute, so a call to a method the collaborator does
  not have passes: standing for a collaborator that has a class in the repository, it is the I6
  finding even when the methods the test uses exist. Give the double the collaborator's shape:
  `create_autospec`, `spec=`, or a small fake class. `create_autospec` imports the
  collaborator's class: use it when that module does nothing while it loads, and a fake
  otherwise. An `async def` collaborator gets an `AsyncMock` or an `async def` fake; a plain
  `Mock` returns something that cannot be awaited.
- **V2** — an error path is asserted by the exception's own type, and by its message where the
  unit states one. The wrong type is a boundary: the language accepts any, and a type hint is not
  checked at run time. Where a type checker is one of the project's gates, it is a boundary only
  for input that reaches the unit unchecked. `None` is the absent value. An accidental result is
  an exception the interpreter raises from inside the unit — `TypeError`, `AttributeError`, the
  `ValueError` of a conversion the unit does not guard — or a coerced value: `True` counted as
  `1`.
- **V4** — a coroutine is awaited by the test, through the async plugin the suite's existing
  tests use: pytest runs no `async def` test by itself. A thread the unit starts is joined.
- **P1** — a double that never answers shows as a test that hangs: the runner has no timeout of
  its own. A timeout plugin's marker raised to let a test pass is the raised timeout.
- **C1** — `monkeypatch` puts back what it set, a fixture releases after its `yield`, and
  `unittest.mock.patch` undoes itself as a decorator or in a `with`; one begun with `.start()`
  needs its `.stop()`. A direct assignment to a module attribute or to `os.environ` is never
  put back.
- **F1** — the language keeps no test module inside a source file: any change to a source file
  is a change to production.
- **F3** — a skipped test is `pytest.mark.skip`, `skipif`, `xfail`, a call to `pytest.skip`, or
  `unittest.skip`. An `assert` is the assertion: a comparison on a line of its own asserts
  nothing.
- **F6** — `unittest.mock` is the standard library's facility for doubles and belongs to any
  runner. A `unittest.TestCase` class under pytest runs, so it is a matter of the suite's style
  (S2). The breach is a pytest fixture, marker or bare test function in a suite the profile's
  command runs with `unittest`: that runner skips the bare function, never calls the fixture,
  and runs a marked test as if the marker were not there.
- **E4** — red at the assertion is a `FAILED` test whose failure block ends in
  `<file>:<line>: AssertionError` — under `--tb=short`, in `E   AssertionError` below the test's
  line. A changed `match` prints the unit's own exception first, chained to it: that is the
  red of that inversion. The summary's `FAILED` line may be cut before its reason: read the
  block, from a file when the run is long. An `ERROR` line is a fixture that broke, and
  `Interrupted: … during collection` is a file that did not load: neither is the red run. To
  invert an expected exception, change the `match` pattern of `pytest.raises`, or the message
  the test compares; expecting another type lets the unit's own exception surface, and what
  fails then is not an assertion.

## Seams and doubles

- A seam is one of:
  - an argument or a constructor parameter (I5) — the one to use when the unit offers it;
  - a name the unit's module looks up when the behavior runs — an imported module, class or
    function, or a module global — replaced on that module, and put back;
  - an attribute of a class or an object the unit reaches when it runs, where it can be set. A
    type implemented in C refuses — `datetime.datetime`, for one: replace the name the unit's
    module holds for it;
  - the process environment — a variable, the working directory — through `monkeypatch`.
- Doubles come from `unittest.mock`, or are small hand-written fakes, and `monkeypatch` installs
  them — unless the project's rules, or the suite's existing tests, use another facility.
- **Replacing a name is always possible here, which is what I7 restrains:** a collaborator that
  is logic of the same codebase runs real, however little a `patch` costs.
- **No seam:** the boundary is reached **while the unit's module loads** — module-level code
  that connects, opens or calls out, or a default argument or class attribute built from such a
  call. Importing the unit runs the real thing, during collection, before a test can replace
  anything; every behavior of that module passes through it, since none can be reached without
  the import (I8). An import delayed into the test, with the dependency replaced first, holds
  only until another module of the session imports the unit: it is not a seam. Nor is making
  the real dependency harmless — a temporary directory, an in-memory database on the real
  driver: the real thing still runs. A boundary reached from another process, or from inside a
  compiled extension, has no seam either. A setting the module only reads from the environment
  while it loads is not this case: the module's attribute, or a copy of the module run with the
  variable set, is its seam (I3).

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| PY-1 | CRITICAL (I3) | a double placed where a name is defined, not where the unit looks it up | the unit does `from x import y`, and the test patches `x.y` after the unit was imported |
| PY-2 | CRITICAL (I3) | a value the unit reads while loading, set after the unit is imported | a variable the unit reads at module level, set in a test or a fixture, with the unit imported at the top of the test file and neither a `setattr` on the unit's module nor the module's code run again after it |
| PY-3 | CRITICAL (I4) | one single-use answer handed to several calls | a generator, an iterator, an open stream or a coroutine object as a double's `return_value`, or built once and returned to every call; a plain value returned to every call is not this |
| PY-4 | CRITICAL (P1) | a fixed wait | `time.sleep`, or an awaited sleep with a real delay, inside a test; a raised timeout marker |
| PY-5 | CRITICAL (I2) | the real filesystem through the runner's own fixtures | `tmp_path`, `tmp_path_factory`, `tmpdir` or `tempfile` in a unit test |
| PY-6 | CRITICAL (F5) | a double or a mutable object shared by scope | built at module level, as a class attribute of a test class, or by a fixture with `scope="class"`, `"module"` or `"session"`, and configured or changed by tests |
| PY-7 | CRITICAL (F3) | a check that asserts nothing | a comparison with no `assert` in front of it; a call to a mock attribute that is not one of its `assert_…` methods (`double.called_once_with(…)`), which older interpreters answer with another mock |
| PY-8 | MAJOR (S2) | two test styles in one suite | `unittest.TestCase` classes in a suite whose tests are functions with fixtures, or the reverse under a pytest command; in a suite `unittest` runs, the reverse is the F6 finding and is not reported here as well |
| PY-9 | MAJOR (V2) | an expected error any failure satisfies | `pytest.raises(Exception)` or `BaseException`, or `assertRaises(Exception)`, with no `match`: a broken double raises one too |

## Canonical example

A unit that receives a client and a clock, and reads one module global when it runs. The names
are illustrative: write the test with the suite's own. A rule id in a comment is for the reader
of this file: leave it out of the project's test.

```python
from datetime import datetime, timezone
from decimal import Decimal
from unittest import mock

import pytest

from shop import shipping
from shop.rates import RatesClient
from shop.shipping import ShippingEstimator


@pytest.fixture
def rates():
    # The collaborator's own shape: a method it does not have fails the test (I6)
    return mock.create_autospec(RatesClient, instance=True)


@pytest.fixture
def estimator(rates):
    return ShippingEstimator(rates=rates, clock=lambda: datetime(2026, 3, 2, 9, 0, tzinfo=timezone.utc))


def test_estimate_charges_the_region_rate_for_each_kilogram(estimator, rates):
    rates.rate_for.return_value = Decimal("7.50")

    assert estimator.estimate("north", weight_kg=2).amount == Decimal("15.00")


def test_estimate_ships_free_from_the_free_weight_on(estimator, rates, monkeypatch):
    # A module global the unit looks up when it runs: set on the unit's module, put back by itself
    monkeypatch.setattr(shipping, "FREE_FROM_KG", 10)
    rates.rate_for.return_value = Decimal("7.50")

    assert estimator.estimate("north", weight_kg=10).amount == Decimal("0.00")


@pytest.mark.parametrize("weight_kg", [0, -1], ids=["zero", "negative"])
def test_estimate_refuses_a_weight_that_is_not_positive(estimator, weight_kg):
    with pytest.raises(ValueError, match="weight must be positive"):
        estimator.estimate("north", weight_kg=weight_kg)
```
