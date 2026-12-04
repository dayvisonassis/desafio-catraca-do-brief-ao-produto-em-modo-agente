# JavaScript and TypeScript — Unit Tests

> The language file of `references/unit-rules.md` for suites written in JavaScript or
> TypeScript. It states those rules in the language's idiom and binds like them. The project's
> runner, commands and own rules still come from its `GATES.md`.

## Detection

- A `package.json` owns the suite's sources, and its test files are JavaScript or TypeScript.
- The runner is the one the repository shows in use: its config file, the manifest script that
  runs the tests, and the API an existing test of the suite imports.

## Toolchain conventions

- **The toolchain fixes nothing.** The language has several runners, and each project chooses
  where tests live and how they are named. A runner that is merely installed, or built into the
  runtime, reveals nothing: the suite shows in a runner config, a manifest script or an existing
  test, or the profile is not declared.
- **One selection is one test file:** the profile's `<run-one>` followed by the file's path.
- **Count and timing** are read from the runner's own output, never from how long the command
  took: the count from its summary of tests run, passed and failed; the timing from the
  duration it reports per test or per group. A summary total that includes starting the
  process is not the tests' time.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S2** — never mix module systems. A suite is CommonJS or ES modules, as its existing tests
  and the manifest show.
- **I3** — the stack resolves dependencies when a module loads, so a double installed after the
  import is not the one the unit holds: declare module doubles, and any global the unit reads
  while loading, **before** the import. In ES modules a static `import` runs before every
  statement of the file, wherever it is written: "before" there is the runner's own way of
  declaring a module double, or a dynamic `import()` of the unit placed after the declaration.
  A unit that receives its collaborators as arguments binds to nothing at load: I3 has no
  subject there.
- **I4** — an answer that can be consumed only once is a stream, an iterator, or a thenable
  that carries state, such as a query builder. One of them returned to several awaited calls is
  the usual cause of a promise that never settles — or, for a generator already read to its
  end, of a later call that silently reads nothing. A plain value, or a promise of one, answers
  every call.
- **I6** — a double returns something awaitable where the real collaborator does.
- **V2** — in plain JavaScript the wrong type is a boundary: the language accepts any. Where
  the sources are type-checked (TypeScript), it is one only for input that reaches the unit
  unchecked at run time. An accidental result is `NaN` or a coerced value.
- **V4** — a test never finishes before the unit's own promises do. Advance fake timers or
  await the result.
- **P1** — a double that never settles shows as a test that runs until its timeout.
- **C1** — fake timers are restored.
- **F1** — tests live in their own files, unless the profile says the suite keeps them inside
  the sources: without that, any change to a source file is a change to production.

## Seams and doubles

- A seam is one of:
  - an argument or a constructor parameter (I5);
  - the module itself, when the suite's runner can substitute a module as the profile's
    commands run it;
  - a global the test can set and put back: an environment variable, or a global function the
    unit calls — the clock, timers, randomness, the network entry point — through the runner's
    own facility for it where it has one (fake timers, a method double).
- Use the runner's own facilities for doubles, unless the project's rules say otherwise.
- **No seam:** the unit imports or builds the boundary dependency itself — a client, a
  connection, a file handle — the suite's runner cannot substitute that module, and no global
  the test controls stands between the unit and the boundary (I8). A runner flag the profile's
  commands do not pass does not make a module substitutable, and making the real dependency
  harmless — patching a built-in module's exports, running from a scratch directory — is not a
  seam: the real thing still runs.

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| JS-1 | CRITICAL (I3) | a module double, or a global the unit reads while loading, set after the unit is loaded | the unit loaded above the declaration — or, in ES modules, by a static `import` anywhere in the file — with nothing that moves the declaration up |
| JS-2 | CRITICAL (I4) | one single-use answer handed to several awaited calls | a stream, an iterator or a stateful thenable built once and returned by a double to every call; a plain value returned to every call is not this |
| JS-3 | CRITICAL (P1) | a fixed wait instead of the result or a fake timer | a timer or sleep awaited inside a test, or a raised timeout |
| JS-4 | MAJOR (S2) | two module systems in one suite | `require` and `import` used for the same purpose across the suite's files |

## Canonical example

None here: how a double is declared differs between the language's runners. The model is an
existing test of the suite, as the profile's "Project rules" fallback says.
