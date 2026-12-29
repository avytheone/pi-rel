# pi-rel

**One tool. One table of files. One DuckDB session across tool calls.**

[Why SQL?](#why-sql) · [Try it](#try-it) · [How it works](#how-it-works) · [Benchmark](#benchmark) · [Contributing](#contributing)

`pi-rel` is an experimental [Pi](https://pi.dev/) extension. It gives a coding
agent a single tool, `sql({ query })`, and presents the working directory as a
DuckDB table called `files(path, content)`. Each row is a text file.

## Why SQL?

Suppose a text replacement should change 30 files, but only 29 changed.
**Which one did the agent miss?**

The agent can [save the target rows](#how-it-works) before editing, then
join them with the current files to find the one that stayed the same.
DuckDB keeps both sets across tool calls. The model only needs to see one
file path.

A shell script can answer the same question. With SQL, the agent can give a
selection a name and reuse it across calls without parsing command output.
A reviewer can see the scope of an edit in `WHERE` and the change in `SET`.

Why make SQL the **only** tool? If the agent can always fall back to a shell,
it's hard to tell how far SQL can take it.

### Freehand as a reference point

[Freehand](https://github.com/microsoft/FreeHand) from Microsoft Research
gives the model one `bash` tool and lets it decide what to keep in context.
We share Freehand's preference for a single general-purpose tool. A DuckDB
session lets us explore a related question. **What needs to enter the
model's context in the first place?** In the example above, the agent can
refer to all 30 originals by a single name, `targets`.

Our goal is to **match or exceed Freehand's success rate at a lower cost
per verified solution**, using fewer tokens along the way. A fair comparison
would use the same model, tasks and independent checks. We haven't run that
comparison yet. The Bash entry in our [benchmark](#benchmark) uses Pi's
built-in tool.

## Try it

With [Pi](https://pi.dev/) configured and Git and npm on your `PATH`, start in
an empty scratch directory. Pi fetches the extension directly from GitHub.
No npm release or separate DuckDB CLI is needed.

```sh
mkdir pi-rel-demo && cd pi-rel-demo
printf '3\n5\n' > numbers.txt
pi -e git:github.com/avytheone/pi-rel
```

Ask Pi:

> Add the numbers in numbers.txt, write the sum to sum.txt, and verify it.

You should get a file named `sum.txt` containing `8`. The `-e` flag loads the
extension for one invocation. To keep it enabled **only in this project**:

```sh
pi install --local git:github.com/avytheone/pi-rel
pi
```

Pi loads project resources after you trust the project. To remove the package,
run `pi remove --local git:github.com/avytheone/pi-rel`. If another extension
also controls the tool list, isolate this one with
`pi -ne -e git:github.com/avytheone/pi-rel`.

> [!IMPORTANT]
> **SQL writes change real files.** Start with a disposable copy. The current
> engine handles small, flat directories, not a recursive repository tree.
> Restricting the model's tools is not an operating-system sandbox.

## How it works

Pi keeps your model and provider. The extension activates `sql` and supplies a
short relational prompt unless you provide your own system prompt. The first
query loads the working directory into an in-memory DuckDB database. Temporary
objects survive tool calls within the session. File edits survive exit.

For the text replacement above, the agent can save the matching JavaScript
files and edit that exact set in one call.

```sql
CREATE TEMP TABLE targets AS
SELECT path, content FROM files
WHERE path LIKE '%.js' AND contains(content, 'oldName');

UPDATE files
SET content = replace(content, 'oldName', 'newName')
WHERE path IN (SELECT path FROM targets);
```

On the next call it can ask which targets are still identical to their
originals. If every target changed, this query returns no rows.

```sql
SELECT path FROM targets t JOIN files f USING (path)
WHERE f.content = t.content
ORDER BY path;
```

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
