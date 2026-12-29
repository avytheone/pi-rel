// RouterAI, one model, common budget. Read the key from stdin and never pass it to Pi.
import { trial, cases, model, reject } from './trial.mjs'
import { mkdir, appendFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import assert from 'node:assert/strict'
const [out, limit, subset = 'all', concurrency = '6'] = process.argv.slice(2)
const cap = Number(limit),
  workers = Number(concurrency)
assert(out && cap > 0 && cap <= 1000 && Number.isInteger(workers) && workers >= 1 && workers <= 9)
const arms = ['bash', 'codemode', 'sql']
const wanted = subset.split(',')
const include = (f, a) => subset === 'all' || wanted.includes(f.id) || wanted.includes(f.id + '-' + a)
assert.ok(
  subset === 'all' ||
    wanted.every((s) => cases.some((f) => s === f.id || arms.some((a) => s === f.id + '-' + a))),
)
const selected = cases.filter((f) => arms.some((a) => include(f, a)))
assert.ok(selected.length)
await mkdir(out)
const key = await new Promise((ok) => {
  const rl = createInterface({ input: process.stdin, terminal: false })
  rl.once('line', (v) => {
    rl.close()
    process.stdin.pause()
    ok(v.trim())
  })
})
if (!/^sk-[A-Za-z0-9_-]+$/.test(key)) throw Error('Missing RouterAI key')
const clean = (s) => String(s).replaceAll(key, '[redacted]')
const log = (name, x) => appendFile(out + '/' + name + '.jsonl', clean(JSON.stringify(x)) + '\n')
const api = 'https://routerai.ru/api/v1/'
const headers = { authorization: 'Bearer ' + key, 'content-type': 'application/json' }
const prices = {
  input: 0.00085251504,
  read: 0.000042625752,
  write: 0.0010656438,
  output: 0.0042625752,
}
const auth = await fetch(api + 'key', {
  headers,
  redirect: 'error',
  signal: AbortSignal.timeout(25000),
})
if (!auth.ok) throw Error('RouterAI /key HTTP ' + auth.status)
await auth.body.cancel()
const rates = await fetch(api + 'models', { redirect: 'error', signal: AbortSignal.timeout(30000) })
const actual = (await rates.json()).data.find((m) => m.id === model).pricing
for (const [k, src] of Object.entries({
  input: 'prompt',
  write: 'input_cache_write',
  read: 'input_cache_read',
  output: 'completion',
})) {
  if (!(+actual[src] > 0)) throw Error('Check provider pricing')
  prices[k] = Math.max(prices[k], +actual[src])
}
const settings = {
  model,
  effort: 'high',
  route: 'chat/completions',
  cap,
  workers,
  prices,
  pi: '1.9.0',
  duckdb: '2.0.1-r.2',
  subset,
  cases: selected.map((x) => x.id),
  short: { requests: 7, timeout: 180, maxTokens: 4096 },
  long: { requests: 14, timeout: 360, maxTokens: 3072 },
}
await writeFile(out + '/settings.json', JSON.stringify(settings, null, 2))
let reserved = 0,
  pending = 0,
  stop = '',
  posted = 0
const used = () => Math.round(reserved * 100) / 100
async function broker(run, data, res) {
  // Allow only native text requests. No upstream routing options or extra services.
  const body = JSON.stringify({
    model,
    messages: data.messages,
    tools: data.tools,
    stream: true,
    stream_options: { include_usage: true },
    reasoning_effort: 'high',
    max_completion_tokens: run.maxTokens,
  })
  const bytes = Buffer.byteLength(body)
  const bound = 1.08 * ((bytes + 1700) * prices.write + run.maxTokens * prices.output)
  while (!stop && !run.closed && reserved + bound > cap && pending > 0) await sleep(100)
  if (stop || run.closed || reserved + bound > cap) {
    run.stop = stop || 'budget'
    return reject(res, run.stop)
  }
  const e = {
    job: run.id,
    step: run.requests.length + 1,
    tool: run.onlyTool,
    effort: 'high',
    bytes,
    bound,
  }
  run.requests.push(e)
  pending++
  reserved += bound
  posted++
  const start = Date.now()
  try {
    const r = await fetch(api + 'chat/completions', {
      method: 'POST',
      headers,
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(110000),
    })
    e.http = r.status
    e.responseId = r.headers.get('x-generation-id')
    if (!r.ok) {
      const txt = clean(await r.text()).slice(0, 240)
      throw Error(r.status + ' ' + txt)
    }
    const raw = await r.text()
    const output = []
    for (const line of raw.split('\n')) {
      if (!line.startsWith('data:')) continue
      const s = line.slice(5).trim()
      if (s === '[DONE]') {
        e.terminal = true
        break
      }
      if (!s) continue
      const x = JSON.parse(s)
      if (x.error) throw Error(clean(x.error.message).slice(0, 200))
      e.responseId ??= x.id
      e.reportedModel ??= x.model
      const u = x.usage
      if (u) {
        e.input = u.prompt_tokens ?? e.input
        e.read = u.prompt_tokens_details?.cached_tokens ?? e.read
        e.write = u.prompt_tokens_details?.cache_write_tokens ?? e.write
        e.output = u.completion_tokens ?? e.output
        e.reasoning = u.completion_tokens_details?.reasoning_tokens ?? e.reasoning
        e.reportedCost = u.cost ?? e.reportedCost
      }
      if (x.choices?.[0]?.finish_reason) e.finish = x.choices[0].finish_reason
      output.push(line)
    }
    if (!e.terminal || !e.finish) throw Error('Incomplete stream: ' + raw.length + ' bytes')
    if (e.reportedModel && !e.reportedModel.includes('gpt-6.3-astra'))
      throw Error('Unexpected model ' + e.reportedModel)
    if (Number.isFinite(e.input) && Number.isFinite(e.output)) {
      e.ceiling = Math.max(
        1.08 *
          ((e.input - (e.read ?? 0)) * prices.write +
            (e.read ?? 0) * prices.read +
            e.output * prices.output),
        e.reportedCost ?? 0,
      )
      reserved += e.ceiling - bound
    } else if (Number.isFinite(e.reportedCost) && e.reportedCost > 0) {
      e.ceiling = e.reportedCost * 1.08
      reserved += e.ceiling - bound
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(output.join('\n\n') + '\n\ndata: [DONE]\n\n')
  } catch (err) {
    e.error = clean(err + ' ' + (err.cause ?? '')).slice(0, 300)
    console.log('ERROR', run.id, e.error)
    run.stop = 'transport'
    if ([401, 402, 403, 404, 400, 429].includes(e.http) || posted <= 3) stop = 'upstream'
    reject(res, run.stop)
  } finally {
    pending--
    e.ms = Date.now() - start
    await log('ledger', e)
    console.log('REQ', e.job, e.step, e.http, e.input, e.output, e.reportedCost, 'reserved', used())
  }
}
async function attempt([f, a]) {
  const r = await trial(f, a, broker)
  await log('results', r)
  console.log(
    'RESULT',
    r.id,
    r.verified ? 'PASS' : 'FAIL',
    r.finished ? 'done' : r.stop || r.error,
    r.requests.length,
    Math.round(r.seconds) + 's',
  )
  if (r.protocolError) {
    stop = 'protocol'
    console.log(clean(r.protocolError))
  }
  if (r.stop === 'budget') stop = 'budget'
  return r
}
try {
  const stages = [
    selected.slice(0, 1),
    selected.slice(1, 8),
    selected.slice(8, 11),
    selected.slice(11),
  ]
  for (const group of stages) {
    const jobs = group
      .flatMap((f, i) => arms.map((_, j) => [f, arms[(i + j) % 3]]))
      .filter(([f, a]) => include(f, a))
    let next = 0
    await Promise.all(
      Array.from({ length: Math.min(workers, jobs.length) }, async () => {
        while (!stop && next < jobs.length) {
          const r = await attempt(jobs[next++])
          if (group === stages[0] && !r.requests.some((x) => x.terminal)) stop = 'calibration'
        }
      }),
    )
    if (stop) break
  }
} finally {
  await writeFile(out + '/end.json', JSON.stringify({ stop, reserved, posted }))
  console.log('END', stop, reserved, posted)
}
