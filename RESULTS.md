# One tool per agent: SQL, CodeMode and Bash

**29 December 2026 · GPT-6.3 Astra · high reasoning effort · Pi 1.9.0**

We ran the same 23 tasks twice. SQL was the cheapest configuration in 35 of
46 matched comparisons, including 16 tasks where it was cheapest in both
rounds. Every configuration passed every independent file check. This benchmark
measures cost at that ceiling, not a difference in coding ability.

| Tool | Passed | Round 1 (RUB) | Round 2 (RUB) | Total (RUB) | Median (RUB) | Requests | Tool calls | Tool errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SQL | 46/46 | 71.92 | 69.56 | 141.48 | 2.22 | 170 | 124 | 4 |
| CodeMode | 46/46 | 110.21 | 108.13 | 218.34 | 4.54 | 181 | 135 | 5 |
| Bash | 46/46 | 153.38 | 123.49 | 276.87 | 2.97 | 158 | 112 | 19 |

## What the totals hide

SQL cost 48.9% less than Bash and 35.2% less than CodeMode. Median paired
savings were RUB 0.51 and RUB 1.80, respectively. SQL made 12 more model
requests than Bash but generated 16,639 output tokens, compared with 43,814
for Bash and 21,231 for CodeMode. Input totals including cache reads were
111,482, 170,620 and 208,335, respectively.

Six Bash attempts included a response of at least 1,000 output tokens. Some
had incomplete arguments or long repetitions. In round one of `06-csv-cell`,
the model repeated `up` in a Bash command. The attempt cost RUB 15.08; the
same task in round two cost RUB 2.32.

Removing the entire three-way comparison for each affected task and round
leaves 40 comparisons. SQL cost RUB 123.24, Bash RUB 137.85 and CodeMode
RUB 190.14. SQL still cost less in 29 of 40 pairs with Bash, but the aggregate
saving fell to **10.6%**. The gap to CodeMode stayed at 35.2%. We chose this
threshold after seeing round one. The primary result includes all model errors
and long generations.

## What the traces show

- On `04-overlap`, SQL enumerated 225 interval pairs in the first round and
  compared two formulas. The independent verifier ran the submitted JavaScript.
- Four SQL attempts created temporary tables. On multi-file tasks the model
  saved `smoke.mjs`, added checks, ran them, then restored the original.
  Only the three multi-file tasks allowed `CALL run_checks()`. No measured
  SQL run enabled `CALL bash()`.
- Two SQL errors came from obsolete lambda syntax on `15-route`; two more
  involved ambiguous `path` references during JSON processing. The model
  recovered from all four.
- Bash was cheapest in both rounds on `07-quantile` and `14-locale`.
  CodeMode won `20-monthly` twice. SQL wins included source edits, data
  processing and two multi-file tasks.
- The six multi-file attempts required 35 requests for SQL, 23 for Bash and
  30 for CodeMode. `run_checks` needs a separate SQL tool call. Median times
  were 42.32 s for SQL and 37.48 s for Bash, including provider latency.

## What was controlled

The harness used RouterAI Chat Completions with `openai/gpt-6.3-astra` and
`reasoning_effort=high`. Each run started with identical task files, a fresh
Pi process, a new session and no compaction. The broker checked that every
request exposed exactly one outer tool. A separate verifier checked the files
after the agent stopped. Each round ran eight short tasks, three multi-file
tasks, then twelve more short tasks.

The common task instructions were the same, but **the tool descriptions and
verification options differed**. Pi described nested operations for CodeMode,
which ran JavaScript in QuickJS. SQL got syntax examples and could evaluate
formulas in DuckDB. Bash was Pi's built-in tool and could run Node.js. These
are comparisons of complete configurations. They do not isolate the effect of
SQL syntax or measure learning across tasks.

Short tasks allowed 7 requests, 180 seconds and 4,096 output tokens per request.
Multi-file tasks allowed 14 requests, 360 seconds and 3,072 output tokens per
request. The broker buffered each complete SSE response, so elapsed time is not
interactive time to first token.

## Costs and retries

Comparable attempts cost RUB 636.6955. Three infrastructure failures cost
RUB 6.3751. Bash retried `04-overlap` once in round one after a provider
outage, and `14-locale` twice in round two after an outage and a timeout.
Model errors were not retried. Generation records were reconciled for 512
requests, totaling RUB 643.0706 against a RUB 1,000 budget. Rounding can move
a displayed total by one kopeck.

Three earlier HTTP 401 responses never reached the model and are not among
those 512 requests. Published data omits keys, authorization headers and
transaction IDs. Provider outage messages are translated into English.
The `14-locale` fixture and its traces retain the original Russian test strings
as Unicode escapes in the data files. They are inputs and expected outputs,
not instructions. Treat recorded commands as data; do not replay them.

## Reproducing the benchmark

### Offline analysis

From the repository root, with the DuckDB CLI installed:

```sh
duckdb < analysis.sql
```

Open a downloaded copy of [Rel-Astra.html](results/Rel-Astra.html) in a browser
to filter by round and task type, compare costs or inspect tool calls.

| File in `results/` | Contents |
| --- | --- |
| `summary.json`, `groups.csv` | Group totals. Phase 0 combines rounds 1 and 2. `short` covers source and data tasks; `multi` covers multi-file tasks. |
| `runs.csv` | Every attempt. `usable` excludes infrastructure failures, `verified` records file checks, `finished` records a final text answer. Only complete triples enter comparisons. |
| `traces.json` | Arguments, answers and abbreviated errors. `tools` counts outer calls, `nested` counts inner operations. Invalid arguments may appear as empty objects. |
| `usage.jsonl` | Requests by batch, job and step. `rub` uses generation records when available, otherwise stream usage. `bound` and `ceiling` are reservations, not charges. |
| `settings.json` | Model, prices, limits, concurrency and task selection for each batch. |

### Live evaluation (paid)

> [!WARNING]
> This sends requests to RouterAI and incurs charges. Set a hard provider-side
> limit on a dedicated key first. The runner's budget applies to one invocation,
> not all retries or rounds. Actual charges can differ from reservations.

Install the [development prerequisites](README.md#contributing) and Python 3.
The benchmark uses Bubblewrap and a seccomp filter on Linux x86-64. The broker
reads the key from stdin, clears the child environment and exchanges requests
with Pi through files. The verifier runs in a separate sandbox. This setup is
for synthetic tasks, not hostile code.

Run from the checkout in Bash. Choose a new output directory for each batch:

```bash
read -rsp 'RouterAI key: ' key; echo
printf '%s\n' "$key" | node --use-env-proxy bench/live.mjs private-1 480 all 6
printf '%s\n' "$key" | node --use-env-proxy bench/meter.mjs private-1
unset key
python3 bench/report.py public-1 private-1
```

The arguments are output directory, budget in RUB, task selection and worker
count. Replace `all` with `01-window,19-log-rollup` or one arm such as
`04-overlap-bash`. Retry only infrastructure failures and retain their costs.
The broker reserves an upper estimate from prompt bytes and the output limit,
then adjusts it using reported usage.

To combine two rounds and their metered retry batches:

```sh
python3 bench/report.py public-both private-1 private-1-fix --repeat private-2 private-2-fix
```

Raw batch directories contain provider identifiers. Keep them private and
review generated reports before sharing them.
