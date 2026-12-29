# pi-rel

**Can a coding agent interact with its environment through a relational model?**

We're exploring whether SQL can serve as a general interface between an
agent and its environment. Our hypothesis is that if an agent can query
its observations, plans and results as tables, it can make fewer mistakes,
use fewer tokens and leave work that's easier to review.

**We start with files.** `pi-rel` is an experimental extension for
[Pi](https://pi.dev/), a coding agent that runs in your terminal.
You describe the task in plain language. **The model writes the SQL.**
It gets one tool, `sql({ query })`, backed by [DuckDB](https://duckdb.org/),
an embedded database. Each text file is a row in `files(path, content)`.

You can try it today in a small directory of text files, without
subdirectories. If you build agents, the [recorded runs](#what-the-agent-actually-did)
show how a model used this interface on 23 tasks.

[Try it](#try-it) · [Walk through an edit](#a-set-first-edit) · [Inspect a trace](#traceability) · [See the results](#benchmark) · [Explore the research questions](#where-we-want-to-take-this)

## Why SQL?

A release manifest lists 30 files to migrate. The agent changed 30 files.
**Did it change the right 30?** Suppose the agent selected files with
`*.js`. It missed `worker.mjs` and edited `api.test.js` by mistake.
Counting writes would hide both errors.

![Of the 30 target paths and 30 changed paths, 29 overlap. Only worker.mjs was missed and only api.test.js was changed outside the release.](docs/images/scope.svg)

The agent can turn the manifest into a table of paths called `targets`.
It can also compare the files before and after the edit to build a second
table called `changed`. In SQL, `EXCEPT` keeps the rows in the first result
that are missing from the second. A reviewer can ask two precise questions.

| Question | Query |
| --- | --- |
| What did the agent miss? | `SELECT path FROM targets EXCEPT SELECT path FROM changed` |
| What did it touch outside the agreed scope? | `SELECT path FROM changed EXCEPT SELECT path FROM targets` |

That is what we mean by **set-first**. Define the scope of the operation,
apply a rule to the set, then check the result against the original scope.
The same queries work for two files or two hundred. The
[walkthrough](#a-set-first-edit) also checks for files where the path is
right but the new text is wrong.

### What the agent gains

A shell script can answer both questions. What interests us about SQL is
that **each answer is a table the next step can use**. This changes how an
agent can approach a task.

- **Compose steps.** If the agent gets the affected paths from compiler
  diagnostics, only the selection query needs to change. The edit and the
  checks can keep using `targets(path)`.
- **Keep working state outside the conversation.** The model can refer to
  `targets` by name on its next call. DuckDB holds the full snapshot, and
  the model can ask for just the files that need another decision.
- **Review a change before applying it.** A reviewer can inspect the selected
  paths and the proposed text separately. If the selection is wrong, the
  agent can revise it before writing a file.

These properties are most interesting when a task involves many related
objects, repeated checks or a decision that depends on several sources.
For a one-line fix in a known file, writing SQL may just add work.

## How it works

An **agent harness** is the software that connects a model to its tools
and feeds the results back into the conversation. Pi provides that loop.
You keep your model and provider. The extension changes how the model
interacts with the workspace.

In the [30-file example](#why-sql), the model can ask for just the
exceptions. Both sets of 30 paths stay in the DuckDB session. Pi returns
two rows to the model, one for each file that needs attention.

```mermaid
flowchart TB
    M[Model] -->|"sql({ query })"| R["Pi + pi-rel"]
    R -->|2 exceptions| M
    R -->|Compare sets| D[(DuckDB session)]
    D -->|2 rows| R
    R <-->|Read and write| F[Text files]
```

| Participant | Role in the migration |
| --- | --- |
| You | Specify the release and the change you want. |
| The model | Writes the SQL to select files, make the edit and check the result. |
| Pi | Sends the task to your model, dispatches tool calls and returns the results. |
| `pi-rel` | Loads files, runs the SQL through DuckDB and writes file changes to disk. |
| DuckDB | Holds the snapshot, evaluates the replacement rule and compares sets of rows. |

The [extension](src/index.ts) activates `sql` and supplies a short system
prompt unless you provide your own. The first call loads eligible files into
an in-memory database. Temporary tables survive across calls in that session.
File edits survive exit.

The model can still read one file at a time or choose a poor rule. Watching
which strategy it actually picks is part of the experiment.

### Freehand as a reference point

[Freehand](https://github.com/microsoft/FreeHand) from Microsoft Research
gives the model a single `bash` tool and lets it decide what to keep in
context. We share the one-tool idea and ask a related question.
**What needs to enter the model's context in the first place?**

Giving the agent only SQL lets us see how far it can get without switching
to the shell. One performance target is to **match or exceed Freehand's success
rate at a lower cost per verified solution** on the same tasks, with the same
model and independent checks. We haven't run that comparison yet. The Bash
entry in our [benchmark](#benchmark) uses Pi's built-in tool.

Even at equal cost, we'd like to know whether the agent misses fewer files,
makes fewer unintended changes or leaves a record that's easier to check.

## Try it

If you're new to Pi, follow the [Pi quickstart](https://docs.earendil.com/pi/latest/quickstart)
to install it and connect a model. You'll also need Node.js 24+, Git and npm.
The following commands create a disposable directory and load the extension
from GitHub.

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

## A set-first edit

Here is one way the model could solve the [demo](#try-it). Each SQL block
can be a separate tool call in the same session. This is a worked example.
The [recorded runs](#what-the-agent-actually-did) show what the model chose
to do on the benchmark.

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

**Want to review the plan first?** Ask the agent to run just the first
statement and show the result of `SELECT * FROM planned ORDER BY path`.
The `UPDATE` writes to disk. There is no built-in approval step.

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
the initial files and intended edits. A view is a saved query. When the
agent asks for `exceptions` again, DuckDB compares the latest session state
against the same plan.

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

## Benchmark

We ran **23 small tasks twice** with GPT-6.3 Astra on high reasoning effort.
Each configuration gave the model one tool in Pi. With SQL the model
queried DuckDB. With CodeMode it wrote JavaScript to call file operations.
With Bash it ran shell commands.

In the SQL runs, `CALL bash()` was disabled. On the three multi-file tasks,
the model could run a local test script through `CALL run_checks()`.
Independent checks evaluated the resulting files in every configuration.

| Tool | Passed | Model requests | Output tokens | Total cost (RUB) |
| --- | ---: | ---: | ---: | ---: |
| **SQL (pi-rel)** | **46/46** | 170 | 16,639 | **141.48** |
| CodeMode | 46/46 | 181 | 21,231 | 218.34 |
| Bash | 46/46 | 158 | 43,814 | 276.87 |

SQL cost **48.9% less than Bash** in these runs, despite making more requests.
Six unusually long Bash generations explain much of the difference. Removing
those six matched comparisons reduces the gap to **10.6%**. All three tools
passed every task, so this experiment cannot rank their coding quality.

### What the agent actually did

On [`04-overlap`](bench/cases.json#L29-L37), the agent had to fix a JavaScript
function so intervals that only touch at an endpoint count as disjoint. In
[round one](results/traces.json#L299-L328), the agent used DuckDB to compare
two ways of expressing the rule across **225 interval pairs**. The check
returned one row, `{"cases":"225","mismatches":"0"}`. A separate verifier
ran the edited JavaScript.

The [124 SQL tool calls](results/traces.json) also show how often the model
used the features in our walkthrough. It created a temporary table in **4 of
46 attempts**. All four were among the six multi-file attempts, and each
saved `smoke.mjs` for later restoration. None of the recorded queries
created a view or used `EXCEPT`.

A single query can still operate on a whole set of rows. These runs show
that the model could solve the tasks through SQL. They leave open how
often it benefits from saving intermediate results between calls.
The [tool descriptions and available checks](RESULTS.md#what-was-controlled)
also differed, so we can't attribute the cost gap to SQL alone.

[Read the analysis](RESULTS.md) · [Inspect the runs](results/runs.csv) · [Download the interactive report](https://github.com/avytheone/pi-rel/raw/refs/heads/main/results/Rel-Astra.html)

## Where we want to take this

The file table is the first test of a broader idea. If the agent can
combine observations, intended actions and evidence about outcomes, it
can decide what still needs work by querying the differences between them.

| Scope | Question | Evidence the agent could combine |
| --- | --- | --- |
| Files in one session **(available today)** | Did the edit reach exactly the intended files? | `files`, a saved target set and a snapshot |
| Tools in a workspace **(proposed)** | Which compiler errors are new in files I touched? | Diagnostics before and after the edit, joined to changed paths |
| Memory across sessions **(proposed)** | Which fixes still need verification after a restart? | Saved plans, versioned writes and check results |
| Several agents **(proposed)** | Has anyone already checked the revision I'm about to test? | Shared observations keyed by revision, test and environment |

### A proposed experiment in test selection

An agent fixes a bug, runs the tests, then edits a shared helper. The tests
passed on the previous version. **Which tests need to run again?**

Imagine keeping two tables of test inputs. One describes the current
workspace. The other records what each test used when it last passed. Each
row identifies a test, a file it depends on and a hash of the file contents.
If two tests use the helper and a third is independent, a change to that
helper should flag exactly the first two.

```sql
SELECT DISTINCT test_id
FROM current_inputs c FULL JOIN last_passing_inputs p USING (test_id, path)
WHERE c.digest IS DISTINCT FROM p.digest
ORDER BY test_id;
```

These two tables are hypothetical. The comparison catches added, removed
or changed inputs if the records are complete and the hashes are non-null.
If the harness cannot account for generated files, environment settings or
other dependencies, it should run the full suite.

### Beyond the working directory

Consider an agent supervising a deployment. Thirty services should run a
new release. Thirty services report success. **Were they the right 30?**
The agent could compare the intended rollout with the services observed
running that version. The two `EXCEPT` queries from the opening example
still work with service IDs in place of paths.

A useful report is only the first step. Before a future harness could act
on it, we'd need to decide who may deploy, how two agents claim work and
what happens after a timeout. Rolling back a database transaction cannot
undo a deployment.

### How we would measure progress

| Hypothesis | What to measure |
| --- | --- |
| Agents stay within the requested scope. | Count missed targets, unintended writes and incorrect edits against an independent specification. |
| Agents use context more efficiently. | Compare total input and output tokens, follow-up calls, elapsed time and cost per verified solution at comparable pass rates. |
| People can review an agent's work more easily. | Give reviewers the same task and ask them to find an out-of-scope edit or an outdated test result. Measure accuracy and time. |
| Steps are easier to reuse. | Replace a manifest with compiler diagnostics. Count how many downstream queries and checks must change. |

One experiment we'd welcome is a migration with two hidden scope errors
and a growing number of files. Give every agent the same task and checks.
Let the model choose its own strategy. Can it keep finding both mistakes
without sending every file through the conversation?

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
