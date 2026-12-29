// Pi runs without IP sockets. Exchange complete HTTP bodies through a per-attempt directory.
import { readFile, writeFile, rename } from 'node:fs/promises'
import { setTimeout as pause } from 'node:timers/promises'
let id = 0
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init)
  const url = new URL(req.url)
  if (url.origin !== 'http://127.0.0.1:8081') throw Error('External URL disabled')
  if (req.method === 'GET') return Response.json({ object: 'list', data: [] })
  if (req.method !== 'POST' || url.pathname !== '/v1/chat/completions') throw Error('Unknown route')
  const path = '/home/' + ++id
  await writeFile(path + '.tmp', await req.text())
  await rename(path + '.tmp', path + '.req')
  while (true) {
    req.signal.throwIfAborted()
    try {
      const r = JSON.parse(await readFile(path + '.reply', 'utf8'))
      return new Response(r.body, { status: r.status, headers: r.headers })
    } catch (e) {
      if (e.code !== 'ENOENT') throw e
    }
    await pause(20)
  }
}
const transport = globalThis.fetch
Object.defineProperty(globalThis, 'fetch', {
  get: () => transport,
  set: () => {},
  configurable: false,
})
