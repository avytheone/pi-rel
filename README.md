# pi-rel

**One tool. One table of files. One DuckDB session across tool calls.**

[Why SQL?](#why-sql) · [Try it](#try-it) · [A set-first edit](#a-set-first-edit) · [Traceability](#traceability) · [Optimization](#optimization) · [Future work](#where-we-want-to-take-this) · [Benchmark](#benchmark) · [Contributing](#contributing)

`pi-rel` is an experimental [Pi](https://pi.dev/) extension. It gives a coding
agent a single tool, `sql({ query })`, and presents the working directory as a
DuckDB table called `files(path, content)`. Each row is a text file.

## Why SQL?

A release manifest lists 30 files to migrate. The agent changed 30 files.
**Did it change the right 30?** It could have missed a worker and edited a
test instead. Counting writes would hide both mistakes.

**Set-first** means the agent defines the whole group of files before it
edits any of them. It can reuse that selection to preview a change, apply it
and check the result. The same queries work for two files or two hundred.

| Question the agent needs to answer | Relational operation |
| --- | --- |
| Which files belong to this release? | Turn the manifest into a table of target paths. |
| What would a filename pattern miss? | Subtract the matching paths from the targets with `EXCEPT`. |
| What should each file look like? | `JOIN` the targets with a snapshot and compute the expected text. |
| What still needs attention? | Compare expected and actual contents and return only mismatches. |

A shell script can do this too. We chose SQL because each query can return
a table the next query can use. The agent can name its selection `targets(path)`.
If compiler diagnostics later replace the manifest as the source of targets,
only the selection query needs to change. As long as it returns one row per
path, **the edit and verification queries stay the same**.

Why make SQL the **only** tool? If the agent can always fall back to a shell,
it's hard to tell how far SQL can take it.

### Freehand as a reference point

[Freehand](https://github.com/microsoft/FreeHand) from Microsoft Research
gives the model one `bash` tool and lets it decide what to keep in context.
We share Freehand's preference for a single general-purpose tool. A DuckDB
session lets us explore a related question. **What needs to enter the
model's context in the first place?** The agent can ask DuckDB to check
every row, then take a closer look at the exceptions.

Our goal is to **match or exceed Freehand's success rate at a lower cost
per verified solution**, using fewer tokens along the way. A fair comparison
would use the same model, tasks and independent checks. We haven't run that
comparison yet. The Bash entry in our [benchmark](#benchmark) uses Pi's
built-in tool.

## Try it

Use [Pi](https://pi.dev/) with a configured model, Node.js 24+, Git and npm.
This creates a disposable directory and loads the extension from GitHub.

```sh
mkdir pi-rel-demo && cd pi-rel-demo && {
  printf 'api.js\nworker.mjs\n' > release.txt
  for file in api.js worker.mjs api.test.js; do
    printf 'import { run } from "sdk-v1";\n' > "$file"
  done
  pi -e git:github.com/avytheone/pi-rel
}
```

Give Pi this task.

> Replace `"sdk-v1"` with `"sdk-v2"` only in the files listed in release.txt.
> Before editing, show me what a `*.js` filter would get wrong. After editing,
> verify that every file matches the intended result. Report any exceptions.

You should see the new import in `api.js` and `worker.mjs`. The test file
should still import `"sdk-v1"`, and the manifest should be unchanged.

The `-e` flag loads the extension for one invocation. To keep it enabled
**only in this project**, run these commands from the project directory.

```sh
pi install --local git:github.com/avytheone/pi-rel
pi
```

Pi loads project resources after you trust the project. To remove the package,
run `pi remove --local git:github.com/avytheone/pi-rel`. If another extension
also controls the tool list, isolate this one with
`pi -ne -e git:github.com/avytheone/pi-rel`.

> [!IMPORTANT]
> **SQL writes change real files.** Start with a disposable copy. The engine
> only handles small, flat directories. It does not sandbox the Pi process.
> Review [limits and host access](#limits-and-host-access) first.

## How it works

Pi keeps your model and provider. The extension activates `sql` and supplies a
short relational prompt unless you provide your own system prompt. The first
query loads the working directory into an in-memory DuckDB database. Temporary
objects survive tool calls within the session. File edits survive exit.

## A set-first edit

Here is one way the agent can solve the [example above](#try-it). Each SQL
block can be a separate tool call in the same session.

### 1. Freeze the scope

Save the original files once. Treat the manifest as data, with one path per
line. Repeating a line should not cause a second edit.

```sql
CREATE TEMP TABLE original AS SELECT * FROM files;

CREATE TEMP TABLE targets AS
SELECT DISTINCT trim(line) AS path
FROM original f, unnest(string_split(f.content, chr(10))) AS t(line)
WHERE f.path = 'release.txt' AND trim(line) <> '';

SELECT count(*) AS target_count FROM targets;
SELECT path FROM targets
EXCEPT
SELECT path FROM original WHERE contains(content, '"sdk-v1"');
```

Expect two targets and no exceptions. Stop if the manifest is empty or
missing, or if any listed file is absent or lacks the old string.

### 2. Check a filename filter

A `*.js` filter finds two files, just as the manifest does. Check the set
difference in both directions before writing any files.

```sql
WITH guess AS (SELECT path FROM original WHERE path LIKE '%.js'),
     missed AS (SELECT path FROM targets EXCEPT SELECT path FROM guess),
     extra AS (SELECT path FROM guess EXCEPT SELECT path FROM targets)
SELECT 'missed' AS issue, path FROM missed
UNION ALL
SELECT 'unexpected', path FROM extra
ORDER BY issue;
```

| issue | path |
| --- | --- |
| missed | `worker.mjs` |
| unexpected | `api.test.js` |

### 3. Apply the rule to the set

Compute the new text for each target. Only paths in `planned` participate in
the update. The agent writes the replacement rule once.

```sql
CREATE TEMP TABLE planned AS
SELECT path, replace(content, '"sdk-v1"', '"sdk-v2"') AS content
FROM original JOIN targets USING (path);

UPDATE files AS f
SET content = p.content
FROM planned p
WHERE f.path = p.path;
```

### 4. Ask for exceptions

Compare the actual changes with the plan. Subtracting entire rows checks
both the path and the text. An unexpected edit to a test file matters just
as much as a missed edit to a worker.

```sql
CREATE TEMP VIEW changed AS
SELECT path, content FROM files
EXCEPT
SELECT path, content FROM original;

CREATE TEMP VIEW exceptions AS
SELECT path, CASE WHEN p.path IS NULL THEN 'unexpected'
                  WHEN c.path IS NULL THEN 'missed'
                  ELSE 'wrong text' END AS issue
FROM planned p FULL JOIN changed c USING (path)
WHERE p.content IS DISTINCT FROM c.content;

SELECT * FROM exceptions ORDER BY path;
```

The example returns no exceptions. The tables `original` and `planned` hold
the initial files and intended edits. The views follow later changes to
`files`, so the agent can rerun the last `SELECT` after a correction.

This checks the session against its own plan. A flawed plan can still pass.
Run a build or test separately to verify that the new import works.

## Traceability

**Which tests actually ran?** The final diff can leave out the answer.

In the [first SQL run of `01-ledger`](results/traces.json#L1579-L1661),
`smoke.mjs` ended up exactly as it started. The recorded SQL shows that the
agent ran additional assertions that the final file no longer contains.

| Call | What the trace shows |
| ---: | --- |
| 1 | Read the workspace. |
| 2 | Edited `feed.mjs`, `format.mjs` and `snapshot.mjs`. |
| 3 | Saved `smoke.mjs` in a temporary table and added assertions. |
| 4 | Ran `CALL run_checks()` and got exit code 0. |
| 5 | Restored `smoke.mjs` from the saved copy. |

<details>
<summary>Query the recorded events with DuckDB</summary>

Run this in a separate DuckDB client from the repository root. The agent's
SQL session has external file access disabled.

```sql
WITH steps AS (
  SELECT generate_subscripts(events, 1) AS step,
         unnest(events) AS ev
  FROM read_json_auto('results/traces.json')
  WHERE "case" = '01-ledger' AND round_id = 1 AND arm = 'sql'
)
SELECT step, ev.files AS written, ev.exit AS exit_code
FROM steps ORDER BY step;
```

The events show which paths were written. Inspect the corresponding
`calls` entries to see the SQL that produced those writes.

</details>

The [benchmark runner](bench/trial.mjs) captures these events. The extension
doesn't maintain its own permanent audit log. Temporary tables disappear on exit.

## Optimization

**Check every file. Send the model the exceptions.** We tried the `*.js`
shortcut on three sizes of the demo. Each time, the edit missed `worker.mjs`
and changed `api.test.js`. The write count matched the target count.

Here is the size of one tool reply for three ways to inspect the result.

| Target files | All paths and contents | All paths | Two exceptions |
| ---: | ---: | ---: | ---: |
| 2 | 256 B | 85 B | 82 B |
| 30 | 2,366 B | 636 B | 82 B |
| 200 | 15,484 B | 4,135 B | 82 B |

The last column reports both names **and why they need attention**. If the
agent needs more detail, it can fetch just those files in the next call.

```sql
SELECT path, issue, content
FROM exceptions JOIN files USING (path)
ORDER BY path;
```

<details>
<summary>What the byte counts measure</summary>

We measured the UTF-8 bytes in the `text` field that [pi-rel](src/engine.mjs)
returns for one standalone query after the simulated edit. The three queries
selected `path, content` from `files`, `path` from `files`, and `*` from
`exceptions`, each ordered by `path`.

The two larger fixtures extend [the demo](#try-it) with `mod1.js` through
`mod28.js` or `mod198.js`. Each starts as a copy of `api.js`. We appended
their names to `release.txt`, one per line with a final newline, and simulated
updating every `.js` file. The full listings include the manifest and test.
No model was involved in this measurement.

</details>

The agent decides **which results to request**. DuckDB decides **how to
compute them**. Run `EXPLAIN SELECT * FROM exceptions` to see the joins and
scans. The engine still loads every eligible file and reads back the full
`files` table after each SQL call to detect writes.

These bytes measure one reply. The model also spends tokens writing SQL
and may need follow-up calls. We care about total tokens, requests, elapsed
time and cost per verified solution across the whole task.

## Where we want to take this

An agent fixes a bug, runs the tests, then edits a shared helper. The tests
passed on the previous version. **Which tests need to run again?**

We want to record the input paths and content hashes for each test when it
passes. With one row per `(test_id, path)` and a non-null `digest`, the same
set comparison finds tests whose inputs were added, removed or changed.

```sql
SELECT DISTINCT test_id
FROM current_inputs c FULL JOIN last_passing_inputs p USING (test_id, path)
WHERE c.digest IS DISTINCT FROM p.digest
ORDER BY test_id;
```

These two tables are a proposal. Today `pi-rel` exposes files and optional
command results. If the harness cannot account for dependencies such as
environment settings or generated inputs, it should run the full suite.

## Benchmark

We ran **23 tasks twice** with GPT-6.3 Astra on high reasoning effort. Each
configuration exposed one tool. The SQL runs kept `CALL bash()` disabled. On the
three multi-file tasks, the agent could run a local test script through
`CALL run_checks()`. Independent checks evaluated the resulting files.

| Tool | Passed | Model requests | Output tokens | Total cost (RUB) |
| --- | ---: | ---: | ---: | ---: |
| **SQL (pi-rel)** | **46/46** | 170 | 16,639 | **141.48** |
| CodeMode | 46/46 | 181 | 21,231 | 218.34 |
| Bash | 46/46 | 158 | 43,814 | 276.87 |

SQL cost **48.9% less than Bash** in these runs, despite making more requests.
Six unusually long Bash generations explain much of the difference. Removing
those six matched comparisons reduces the gap to **10.6%**. All three tools
passed every task, so this experiment cannot rank their coding quality.

On [`04-overlap`](bench/cases.json#L29-L37), the agent had to fix a JavaScript
function so intervals that only touch at an endpoint count as disjoint. In
[round one](results/traces.json#L299-L328), the agent used DuckDB to compare
two ways of expressing the rule across **225 interval pairs**. The check
returned one row, `{"cases":"225","mismatches":"0"}`. A separate verifier
ran the edited JavaScript.

[Read the analysis](RESULTS.md) · [Inspect the runs](results/runs.csv) · [Download the interactive report](https://github.com/avytheone/pi-rel/raw/refs/heads/main/results/Rel-Astra.html)

## Limits and host access

The SQL tool runs in the Pi process. Use a separate sandbox for untrusted
code or inputs.

| Boundary | Behavior |
| --- | --- |
| Files | Up to 256 top-level UTF-8 files, 512 KiB each, 4 MiB total. No hidden files, symlinks, subdirectories or binary files. |
| Names | 1–200 ASCII letters, digits, underscores, dots or hyphens. No leading dot or hyphen. |
| Edits | `UPDATE` and `INSERT` write through. Existing files cannot be deleted or renamed. Use one writer per directory. |
| Queries | Up to 32 statements per transaction, 250 rows per statement and about 24,000 output characters per call. |
| Resources | DuckDB uses a 128 MB memory limit and a six-second interrupt timer. These are not hard process limits. |

DuckDB external access is disabled. Read data from `files.content`, not from
file functions. A failed SQL transaction discards staged edits. After commit,
files are replaced individually, so a filesystem error can leave a partial
multi-file change. External edits are not continuously synchronized.

<details>
<summary>Optional host execution — disabled by default</summary>

`REL_SMOKE=1` enables the standalone call `CALL run_checks();`. It executes
`smoke.mjs`, which the model can edit. `REL_SHELL=1` enables
`CALL bash('command');` with the permissions of the host process. Both modes
allow arbitrary code execution. Use them only in an isolated, disposable
environment without credentials or sensitive files.

The extension intercepts these calls, records output in `executions` and
refreshes the file snapshot. Query output with `FROM stdout(1)` or
`FROM stderr(1)`. SQL rollback cannot undo host commands.

</details>

## Repository map

| Path | What's inside |
| --- | --- |
| [`src/index.ts`](src/index.ts) | Pi lifecycle, prompt and the `sql` tool |
| [`src/engine.mjs`](src/engine.mjs) | DuckDB session, file snapshots, transactions and write-back |
| [`pi-rel`](pi-rel) | One-shot launcher: `./pi-rel provider/model "task"` from a local checkout |
| [`scripts/`](scripts/) | Local development link installer |
| [`bench/`](bench/) | Tasks, independent checks, isolated runners and report generator |
| [`results/`](results/) | Recorded attempts, tool traces, usage, summaries and offline HTML report |
| [`analysis.sql`](analysis.sql) | Queries that reproduce the published cost comparisons |

## Contributing

Use Node.js 24+ and npm. The offline suite also needs Linux x86-64, Bash,
GNU `timeout` and Bubblewrap with permission to create namespaces. The lockfile
pins Pi 1.9.0 and the DuckDB Node client. No API key is needed for tests.

```sh
git clone https://github.com/avytheone/pi-rel.git
cd pi-rel
npm ci --ignore-scripts
npm test
```

To work on the extension in a separate scratch project:

```sh
work=$(mktemp -d)
npm run link:local -- "$work"
cd "$work"
pi -e ./.pi/extensions/pi-rel
```

The link points to `src/` in your checkout. Keep its `node_modules` in place.
Use `/reload` after edits and `unlink .pi/extensions/pi-rel` to remove the link.
Without a project argument, `npm run link:local` links into the checkout itself.

1. Open an issue or a focused pull request in English. Describe what a user
   can do differently and include a minimal example.
2. Add a regression case for changed behavior and run `npm test`. For engine
   changes, check both the returned rows and the files on disk.
3. Keep the recorded baseline intact. For performance claims, include the model,
   task set, pass counts, and costs. Never commit credentials or raw provider logs.

See [reproducing the benchmark](RESULTS.md#reproducing-the-benchmark) for
local analysis and the separate, paid evaluation workflow.
