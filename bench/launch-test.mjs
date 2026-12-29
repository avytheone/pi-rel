// Exercise the package launcher and the linked Pi extension using a local provider.
import { createServer } from 'node:http'
import { mkdtemp, readFile, writeFile, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const exec = promisify(execFile),
  base = await mkdtemp(join(tmpdir(), 'pi-rel-'))
const cwd = join(base, 'work'),
  agent = join(base, 'agent')
let step = 0,
  problem
const server = createServer(async (req, res) => {
  if (req.method === 'GET') return res.end('{"object":"list","data":[]}')
  try {
    const parts = []
    for await (const part of req) parts.push(part)
    const b = JSON.parse(Buffer.concat(parts))
    assert.deepEqual(
      b.tools.map((t) => t.function.name),
      ['sql'],
    )
    const system = b.messages.filter((m) => ['system', 'developer'].includes(m.role))
    assert.match(JSON.stringify(system), /Your only tool is sql/)
    const scripts = [
      'CREATE TEMP TABLE n AS SELECT 3 AS a; SELECT * FROM files',
      "INSERT INTO files SELECT 'r.txt', CAST(a + 2 AS VARCHAR) FROM n;SELECT content FROM files WHERE path='r.txt';",
    ]
    const i = step++
    assert.ok(i <= scripts.length)
    if (i)
      assert.match(
        JSON.stringify(b.messages.filter((m) => m.role === 'tool').at(-1)?.content),
        i === 1 ? /source_text/ : /5/,
      )
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const emit = (delta, finish_reason = null) =>
      res.write(
        'data: ' +
          JSON.stringify({
            id: 'loop-' + i,
            object: 'chat.completion.chunk',
            created: 1,
            model: b.model,
            choices: [{ index: 0, delta, finish_reason }],
          }) +
          '\n\n',
      )
    emit({ role: 'assistant' })
    if (i < scripts.length) {
      emit({
        tool_calls: [
          {
            index: 0,
            id: 'call_' + i,
            type: 'function',
            function: { name: 'sql', arguments: JSON.stringify({ query: scripts[i] }) },
          },
        ],
      })
      emit({}, 'tool_calls')
    } else {
      emit({ content: 'Done' })
      emit({}, 'stop')
    }
    res.end('data: [DONE]\n\n')
  } catch (e) {
    problem = e
    res.writeHead(400)
    res.end('Unexpected request')
  }
})
try {
  await mkdir(cwd)
  await mkdir(agent)
  await writeFile(join(cwd, 'a.txt'), 'source_text')
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  const provider = {
    baseUrl: 'http://127.0.0.1:' + server.address().port + '/v1',
    api: 'openai-completions',
    apiKey: 'LOCAL',
    models: [
      {
        id: 'offline',
        name: 'Offline',
        reasoning: false,
        input: ['text'],
        contextWindow: 32000,
        maxTokens: 1000,
      },
    ],
  }
  await writeFile(join(agent, 'models.json'), JSON.stringify({ providers: { localtest: provider } }))
  const link = join(import.meta.dirname, '../scripts/link-local.mjs')
  const args = ['-e', './.pi/extensions/pi-rel', '--model', 'localtest/offline', '-p', 'Write the result']
  for (const [command, options] of [
    ['bash', [join(import.meta.dirname, '../pi-rel'), 'localtest/offline', 'Write the result']],
    ['pi', args],
  ]) {
    if (command === 'pi') {
      await exec(process.execPath, [link, cwd])
      await exec(process.execPath, [link, cwd])
    }
    step = 0
    const running = exec(command, options, {
      cwd,
      env: {
        PI_CODING_AGENT_DIR: agent,
        HOME: base,
        PATH: process.env.PATH,
        LOCAL: 'loopback',
        REL_THINKING: 'off',
      },
      timeout: 20000,
    })
    running.child.stdin.end()
    const r = await running.catch((error) => { throw problem ?? error })
    if (problem) throw problem
    assert.equal(step, 3)
    assert.match(r.stdout, /Done/)
    assert.equal(await readFile(join(cwd, 'r.txt'), 'utf8'), '5')
    await rm(join(cwd, 'r.txt'))
    console.log(`OK: ${command} ${options[0]}, SQL-only prompt, state and file persistence`)
  }
} finally {
  server.closeAllConnections()
  server.close()
  await rm(base, { recursive: true, force: true })
}
