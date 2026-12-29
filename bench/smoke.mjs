import { trial, cases } from './trial.mjs'
import assert from 'node:assert/strict'
const cmd = "sed -i 's/h<=24/h<24/' main.mjs"
const steps = {
  bash: [{ command: cmd }, { command: 'cat main.mjs' }],
  codemode: [
    {
      code: 'const x=await tools.read({path:"main.mjs"});store("x",x);await tools.write({path:"main.mjs",content:x.replace("h<=24","h<24")});text("saved")',
    },
    { code: 'text(load("x")&&await tools.read({path:"main.mjs"}))' },
  ],
  sql: [
    {
      query:
        "CREATE TEMP TABLE old AS SELECT * FROM files; UPDATE files SET content=replace(content,'h<=24','h<24') WHERE path='main.mjs';",
    },
    { query: 'SELECT f.content FROM files f JOIN old o USING(path) WHERE f.content<>o.content' },
  ],
  hybrid: [
    { query: "CALL bash('sed -i ''s/h<=24/h<24/'' main.mjs')" },
    { query: 'select content from files where exists(from executions where exit_code=0)' },
  ],
}
export function mock(run, data, res) {
  const n = run.requests.length,
    tool = run.onlyTool
  const script =
    run.group === 'multi'
      ? [
          {
            sql: { query: 'CALL run_checks()' },
            codemode: { code: 'text(await tools.run_checks({}))' },
            bash: { command: 'node smoke.mjs' },
          }[tool],
        ]
      : steps[run.arm]
  assert.ok(n <= script.length)
  if (n === script.length) {
    const s = JSON.stringify(data.messages.filter((m) => m.role === 'tool').at(-1)?.content)
    assert.match(s, run.group === 'multi' ? /exit_code.*0|passed|ok|^""$|no output|smoke/i : /h<24/)
  }
  run.requests.push({ n })
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const send = (delta, finish_reason = null) =>
    res.write(
      'data: ' +
        JSON.stringify({
          id: 'test' + n,
          object: 'chat.completion.chunk',
          created: 1,
          model: data.model,
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        '\n\n',
    )
  send({ role: 'assistant' })
  if (script[n]) {
    send({
      tool_calls: [
        {
          index: 0,
          id: 'call_' + n,
          type: 'function',
          function: { name: tool, arguments: JSON.stringify(script[n]) },
        },
      ],
    })
    send({}, 'tool_calls')
  } else {
    send({ content: 'Done' })
    send({}, 'stop')
  }
  res.end('data: [DONE]\n\n')
}
for (const idx of [0, 8]) {
  await Promise.all(
    (idx ? ['sql', 'bash', 'codemode'] : Object.keys(steps)).map(async (arm) => {
      const r = await trial(cases[idx], arm, mock)
      const ok =
        r.verified === (idx === 0) &&
        r.finished &&
        !r.tools.some((t) => t.error) &&
        !r.stop &&
        r.exit === 0
      console.log(r.id, ok ? 'OK' : JSON.stringify(r).slice(0, 2200))
      if (!ok) process.exitCode = 1
    }),
  )
}
