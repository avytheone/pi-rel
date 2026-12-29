# pi-rel

**One tool. One table of files. A DuckDB session that remembers the last query.**

[Try it](#try-it) · [How it works](#how-it-works) · [Benchmark](#benchmark) · [Contributing](#contributing)

`pi-rel` is an experimental [Pi](https://pi.dev/) extension. Instead of giving
an agent a shell and separate tools for reading and editing files, it gives
it one tool: `sql({ query })`. Each text file is a row in `files(path, content)`.

The interesting part is what **doesn't have to go through the model**. An agent
can save a snapshot, edit a set of files, and compare the result with the
snapshot. DuckDB keeps the intermediate data; the model can ask for just the
rows that changed.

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
objects survive tool calls within the session; file edits survive exit.

For example, the agent can save the original contents and make an edit:

```sql
CREATE TEMP TABLE original AS SELECT * FROM files;

UPDATE files SET content = replace(content, 'oldName', 'newName')
WHERE path LIKE '%.js' AND contains(content, 'oldName');
```

On the next call it can return only the changed paths, without reading the
source back into the conversation:

```sql
SELECT path FROM files f JOIN original o USING (path)
WHERE f.content IS DISTINCT FROM o.content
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
configuration exposed one tool. Independent checks evaluated the resulting files.

| Tool | Passed | Model requests | Output tokens | Total cost (RUB) |
| --- | ---: | ---: | ---: | ---: |
| **SQL (pi-rel)** | **46/46** | 170 | 16,639 | **141.48** |
| CodeMode | 46/46 | 181 | 21,231 | 218.34 |
| Bash | 46/46 | 158 | 43,814 | 276.87 |

SQL cost **48.9% less than Bash** in these runs, despite making more requests.
Six unusually long Bash generations explain much of the difference. Removing
those six matched comparisons reduces the gap to **10.6%**. All three tools
passed every task, so this experiment cannot rank their coding quality.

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
