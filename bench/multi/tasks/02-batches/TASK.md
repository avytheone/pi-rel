# Make the workshop batch counter resumable
Public entry point `run(store, events, beforeCommit)` in `main.mjs`. Inputs are `{id, group, delta}` with integer delta. Persistent state is `{seen: string[], totals: object}`. Use the store contract in store.mjs; a commit is atomic, the snapshot is not a working copy. The hook is synchronous; it receives (event, proposedState), may throw to simulate an interruption, and will not mutate state.
- Apply only the first committed event for an ID. Skip duplicates without invoking the hook. Distinct IDs apply in input order, including zero/negative deltas.
- Call beforeCommit for each new ID immediately before commit. If it throws, propagate the error and do not commit the failing event or anything after it. Earlier commits remain. A later run over the entire input continues without duplicates.
- A successful run returns the committed snapshot. Preserve the public interfaces and do not change the implementation of the supplied store.
- `node smoke.mjs` is a happy-path check. No dependencies.
