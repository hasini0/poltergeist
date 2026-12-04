---
inclusion: fileMatch
fileMatchPattern: ["**/*.test.ts", "**/*.property.test.ts", "shared/**", "server/src/sessions/**", "server/src/sockets/**"]
---

# Testing and reliability

## Rules
- Every engine rule in `engine-invariants.md` has a named fast-check property. Name the test after the rule, for example `at most one active vessel`.
- Tests must be run, not just written. Run `npm test` and `npm run typecheck` from the repo root and report the actual pass/fail output. Never claim a pass you did not see.
- A failing property is a finding. Fix the code, or document why the property is wrong. Do not weaken a property just to make it green. Keep the shrunk counterexample for the write-up.
- Co-locate tests with the code: `*.test.ts` for examples, `*.property.test.ts` for properties.

## Property-based tests
- Build generators for commands, role-valid command sequences, and experience fixtures. Put shared arbitraries in one helper file.
- Fix `numRuns` explicitly (100 for fast checks, fewer for socket tests). Keep seeds in failure output so a failure can be replayed.
- Required properties:
  - at most one active vessel
  - revision never decreases
  - rejected commands leave state unchanged
  - duplicate `commandId` is idempotent
  - sessions are isolated
  - spirit memory is preserved across `migrate`
  - the reducer accepts two different experience fixtures without code changes

## Reliability
- Timers (expiry, grace periods) take an injected clock so tests do not sleep.
- Socket tests use real Socket.IO clients on an ephemeral port and close every socket and server in teardown.
- Handle reconnect, duplicate delivery, and out-of-order snapshots explicitly.
- Keep the whole suite fast, under about 30 seconds, so the test hook (run when an agent turn ends) stays useful.

## Security checks to test
- Participant token cannot send admin commands.
- Malformed or oversized payloads are rejected with a typed error and change nothing.
- Unknown session id or token yields an error with no information leak.
