# JavaScript and TypeScript — Integration Tests

> The language file of `references/integration-rules.md` for suites written in JavaScript or
> TypeScript. It states those rules in the language's idiom and binds like them. The project's
> environment, helpers, data policy and commands still come from its `GATES.md`.

## Detection

- A `package.json` owns the suite's sources, and its test files are JavaScript or TypeScript.
- The runner is the one the repository shows in use: its config file, the manifest script that
  runs the tests, and the API an existing test of the suite imports.

## Toolchain conventions

- **The toolchain fixes nothing.** Each project chooses its runner, where tests live and how
  they are named: the suite shows in a runner config, a manifest script or an existing test, or
  the harness is not declared.
- **One selection is one test file:** the profile's `<run-one>` followed by the file's path.
- **The count** of tests run, passed and failed is read from the runner's own summary, never
  inferred from the command's exit code.

## Generic rules in this language

Every rule applies as written. These are the ones the language gives a specific form:

- **S2** — never mix module systems. A suite is CommonJS or ES modules, as its existing tests
  and the manifest show.
- **D3** — the guaranteed block is a `finally`, or a test-scoped fixture's teardown.
- **D4** — an empty `catch` is never acceptable.
- **F1** — tests live in their own files, unless the profile says the suite keeps them inside
  the sources: without that, any change to a source file is a change to production.

## Seams and doubles

F6 applies as written; the language adds nothing to it.

## Anti-patterns

Each is the form a generic rule's breach takes here, so it is the same finding as that rule,
cited by both ids.

| Id | Severity | Anti-pattern | What a static read shows |
|---|---|---|---|
| JS-1 | CRITICAL (D3) | removal placed after the assertions, outside a guaranteed block | a delete call as the test's last statements, with no `finally` and no test-scoped fixture around it |
| JS-2 | CRITICAL (D4) | a removal failure swallowed | an empty `catch` around a removal |
| JS-3 | MAJOR (S2) | two module systems in one suite | `require` and `import` used for the same purpose across the suite's files |

## Entry point, environment, cleanup and counter

- **Entry point** — what the suite's existing tests import: the app object handed to an
  in-process HTTP client, a base URL, or a test client the framework provides.
- **Environment** — opened in the suite's setup hook and closed in its teardown hook, through
  the profile's helpers (S6).
- **Guaranteed cleanup** — `try { … } finally { … }` inside the test, with every removal
  attempted and the failures reported after all of them ran (D3, D4).
- **Query counter** — the profile's `<counter>` wraps a call and returns how many statements it
  issued, their text, and the call's result.

## Canonical example

The query-growth test (`integration-rules.md`, "Query growth"), with an in-process HTTP client.
Its client and assertion calls are illustrative: write them with the suite's own. The rule ids in its comments are for the reader of this file: leave them out of the
project's test.
`countQueries` stands for `<counter>`, and `insertCustomer`/`deleteCustomer` and
`insertOrder`/`deleteOrder` for the suite's own seed and cleanup helpers. The seed helpers insert
directly and return the id (Q8); the cleanup helpers remove child rows first (D5) and throw when
they removed nothing. `removeAll` is the test file's own helper: it attempts every removal and
then throws naming what was left (D4).

```javascript
it('should not grow the number of queries with the number of orders', async () => {
  const customerIds = []
  const orderIds = []
  const list = () => request(app).get('/orders').set('Authorization', `Bearer ${authToken}`)
  try {
    customerIds.push(await insertCustomer())
    orderIds.push(await insertOrder({ customerId: customerIds[0] }))
    // Unmeasured call with one record in place: caches that load per record fill here (Q6)
    await list()
    const one = await countQueries(list)

    // A distinct customer per order: a per-customer N+1 hides behind a shared one (Q7)
    for (let i = 0; i < 4; i++) {
      const customerId = await insertCustomer()
      customerIds.push(customerId)
      orderIds.push(await insertOrder({ customerId }))
    }
    await list()
    const five = await countQueries(list)

    expect(one.result.status).toBe(200)
    expect(five.result.status).toBe(200)
    expect(five.result.body.items).toHaveLength(one.result.body.items.length + 4)
    expect(five.queries).toHaveLength(one.count)
  } finally {
    await removeAll([
      ...orderIds.map((id) => () => deleteOrder(id)),
      ...customerIds.map((id) => () => deleteCustomer(id))
    ])
  }
})

// Every removal is attempted; a failure is reported only after all of them ran (D4)
async function removeAll(removals) {
  const leftBehind = []
  for (const remove of removals) {
    try {
      await remove()
    } catch (error) {
      leftBehind.push(error.message)
    }
  }
  if (leftBehind.length) throw new Error(`left behind: ${leftBehind.join('; ')}`)
}
```
