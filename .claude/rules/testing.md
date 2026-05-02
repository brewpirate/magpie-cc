---
paths:
  - "tests/**/*.test.ts"
  - "ui/tests/**/*.spec.ts"
trigger_phrase:
  haiku: "bun test behavior di fixtures"
  opus: "bun test rules di behavioral fixtures"
  sonnet: "bun test conventions di fixtures"
---

# Testing

## Framework: `bun:test`

This project uses Bun's built-in test runner. No Jest, Vitest, or Mocha.

```typescript
import { describe, it, expect, beforeEach, mock } from 'bun:test'
```

## Rule: Test Behavior, Not Implementation

```typescript
// WRONG — testing implementation details
it('should call provider.save with correct args', async () => {
  const spy = mock(() => Promise.resolve(issue))
  await createIssue({ provider: { save: spy } })
  expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: '001' }))
})

// CORRECT — testing behavior
it('should create an issue and return it', async () => {
  const issue = await createIssue({ issueId: '001', config, provider })
  expect(issue.state).toBe('NEW')
  expect(issue.id).toBe('001')
})
```

## Rule: Descriptive Test Names

```typescript
// WRONG
it('should work', () => { ... })
it('test transition', () => { ... })

// CORRECT — describes behavior and context
it('should transition from NEW to GROOMED when triage completes', () => { ... })
it('should throw InvalidTransitionError when transitioning from COMPLETE to NEW', () => { ... })
```

## Fixture Builders

Use fixtures from `tests/fixtures/provider.ts` — don't create ad-hoc test data:

```typescript
import { makeIssue, makeProvider, mockService, defaultConfig, jsonRequest } from '@tests/fixtures/provider'

// Stub provider with specific overrides
const provider = makeProvider({ fetchIssue: async () => makeIssue({ state: 'PLANNED' }) })

// Default config parsed through ConfigSchema
const config = defaultConfig()

// Minimal service stub for route tests (accepts provider overrides + config overrides)
const service = mockService({ fetchIssue: async () => makeIssue() }, { maxRetries: 1 })
```

## DI-Based Mocking

Core functions accept injectable `*Deps` parameters. Pass mocks via deps, not by patching globals:

```typescript
// CORRECT — mock via DI
const deps: RunLoopDeps = {
  agentRuntime: {
    name: 'mock',
    runIteration: async () => ({ outcome: 'success', tokens: 10, outputTokens: 5 }),
  },
  verifyIssue: async () => ({ passed: true, failures: [] }),
}
await runLoop(issueId, mode, config, provider, deps)
```

## `mock.module()` Rules

**Critical**: module paths must match production import strings exactly.

```typescript
// CORRECT — matches production import
mock.module('@barf/core/utils/logger', () => ({
  createLogger: () => ({
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  }),
}))

// WRONG — uses wrong alias, mock silently fails
mock.module('@barf/core/utils/logger', () => ({ ... }))
```

**The module consuming the mock must be dynamically imported**:

```typescript
// Setup mocks first
mock.module('@barf/core/utils/logger', () => ({ ... }))

// Then dynamically import the module that uses the mocked dependency
const { rateLimiter } = await import('@barf/server/server/middleware/rate-limiter')
```

**Note**: if the mock targets a transitive dependency (not the module under test directly), static import of the module under test is acceptable since Bun hoists `mock.module` before static imports.

**Critical — full surface required, partial mocks leak across test files:**

`mock.module()` is process-global in Bun — once set, it replaces the real module for every test file in the run. A partial mock silently makes every un-stubbed export `undefined`. When another test file later imports from that module, it loads the partial stub, not the real module.

This has bitten us twice:

- **PR #174**: `traces.test.ts` mocked `@barf/server/mastra` as `{ mastra: {...} }`. When `singleton-boot-path.test.ts` ran later, `import { getMastra }` resolved to `undefined`, triggering a SyntaxError cascade.
- **PR #170**: `KanbanBoard.test.tsx` partially mocked a shared module. `TraceView.test.tsx` running afterward inherited the broken surface, producing "Unhandled error between tests" that Bun's summary counted as 1 fail but emitted no `(fail)` marker.

**Rule**: every `mock.module()` must stub the complete public surface of the target module — every named export. If a test only exercises one export, still stub the rest with benign defaults (`() => {}`, `() => Promise.resolve()`, sentinel return values).

```typescript
// WRONG — partial mock; `getMastra` becomes undefined for other test files
mock.module('@barf/server/mastra', () => ({
  mastra: { getStorage: () => ({ ... }) },
}))

// CORRECT — stubs every export in the module's public surface
mock.module('@barf/server/mastra', () => ({
  mastra: { getStorage: () => ({ ... }) },
  getMastra: () => ({ getStorage: () => ({ ... }) }),
  hasMastra: () => true,
  setMastraProject: async () => {},
  teardownMastra: async () => {},
  MastraNotReadyError: class extends Error { constructor() { super('mock') } },
}))
```

When the target module has many exports, extract the full stub into a reusable fixture (`tests/fixtures/mocks/`) so the complete surface lives in one place.

**Diagnostic for this class of bug**: symptoms include cascading SyntaxErrors across unrelated test files, "Unhandled error between tests" messages, or a 1-fail summary with no `(fail)` marker in the output. Grep raw test output for `Unhandled error between tests` — Bun's summary count is unreliable when cleanup errors trigger.

## Mocking `@barf/server/mastra`

**Rule**: Never call `mock.module('@barf/server/mastra', ...)` directly. Use `installMastraMock()` / `updateMastraMock()` from `tests/fixtures/mocks/mastra.ts`.

**Why**: this bug class has bitten the codebase three times (PR #170, PR #174, PR #191). Each occurrence was a new test file inline-mocking the module and unintentionally poisoning a later-loaded test file's view of `@barf/server/mastra`. The fixture covers the full public surface via a `keyof typeof import(...)` guard (so new exports force a fixture update) and automatically restores the canonical "no project" shape in `afterAll` (so cohort-mounts' 503 contract survives every file-readdir ordering).

```typescript
// CORRECT — file-level install + per-test override
import { installMastraMock, updateMastraMock } from '@tests/fixtures/mocks/mastra'

// Top of file: schedules the afterAll reset to NO_PROJECT_MOCK
installMastraMock({ hasMastra: () => true })

it('filters by issueId', async () => {
  const listWorkflowRuns = mock(async () => ({ runs: [...] }))
  // Per-test override — does NOT re-register afterAll
  updateMastraMock({
    getMastra: () => fakeMastra,
    hasMastra: () => true,
  })
  // ...
})

// WRONG — inline mock.module bypasses the fixture's afterAll reset
mock.module('@barf/server/mastra', () => ({
  getMastra: () => fakeMastra,
  hasMastra: () => true,
  setMastraProject: async () => {},
  teardownMastra: async () => {},
}))
```

**Grep guard**: `grep -rn "mock.module.*@barf/server/mastra" tests/` must return zero hits outside the fixture. Reviewers should reject any PR that reintroduces inline mocking.

## DI Mock Assertions

Asserting on DI-injected function calls (e.g., verifying a state machine calls the right phase adapter) is acceptable — it tests the orchestration contract, not internal wiring.

## Test File Organization

Test files mirror source structure:

```
tests/unit/
  context.test.ts              ← packages/core/src/core/context.ts
  middleware/
    error-handler.test.ts      ← packages/server/src/server/middleware/error-handler.ts
  routes/
    api.test.ts                ← packages/server/src/server/routes/api.ts
  workers/
    pool.test.ts               ← packages/server/src/workers/pool.ts
```

## No Snapshot Testing

This project does not use snapshot tests. Assert on specific values.
