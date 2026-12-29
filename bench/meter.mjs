// Reconcile streamed estimates against actual generation charges. Never requests completions.
import { readFile, appendFile, stat } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { setTimeout as pause } from 'node:timers/promises'
const dir = process.argv[2]
const key = await new Promise((ok) => {
  const rl = createInterface({ input: process.stdin, terminal: false })
  rl.once('line', (v) => {
    rl.close()
    process.stdin.pause()
    ok(v.trim())
  })
})
const rows = async (name) =>
  (await readFile(dir + '/' + name + '.jsonl', 'utf8').catch(() => ''))
    .split('\n')
    .filter(Boolean)
    .map((x) => JSON.parse(x))
const billed = new Map((await rows('charges')).map((x) => [x.responseId, x]))
const tries = new Map()
let idle = 0,
  due = []
while (idle < 100) {
  const all = await rows('ledger')
  const done = !!(await stat(dir + '/end.json').catch(() => false))
  due = all.filter((x) => x.responseId && !billed.has(x.responseId))
  const batch = due.filter((x) => (tries.get(x.responseId) || 0) < 4).slice(0, 6)
  if (!batch.length) {
    if (done) break
    idle++
    await pause(3000)
    continue
  }
  idle = 0
  await Promise.all(
    batch.map(async (x) => {
      const id = x.responseId
      tries.set(id, (tries.get(id) || 0) + 1)
      try {
        const res = await fetch('https://routerai.ru/api/v1/generation?id=' + encodeURIComponent(id), {
          headers: { authorization: 'Bearer ' + key },
          signal: AbortSignal.timeout(18000),
          redirect: 'error',
        })
        const body = (await res.json()).data
        if (!res.ok || !Number.isFinite(body?.total_cost)) return
        const d = {
          job: x.job,
          step: x.step,
          responseId: id,
          chargedRub: body.total_cost,
          model: body.model,
          input: body.native_tokens_prompt ?? body.tokens_prompt,
          output: body.native_tokens_completion ?? body.tokens_completion,
          read: body.native_tokens_cached,
          reasoning: body.native_tokens_reasoning ?? body.tokens_reasoning,
          provider: body.provider_name ?? body.provider,
        }
        await appendFile(dir + '/charges.jsonl', JSON.stringify(d) + '\n')
        billed.set(id, d)
      } catch {}
    }),
  )
  console.log(
    billed.size,
    'charged RUB',
    Array.from(billed.values())
      .reduce((n, x) => n + x.chargedRub, 0)
      .toFixed(4),
  )
  await pause(1200)
}
console.log('remaining', due.length)
