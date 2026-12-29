import { seed, verify, cases } from './trial.mjs'
import { openRel } from '../src/engine.mjs'
import { readFile, writeFile, mkdtemp, rm, symlink, cp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
const tmp = await mkdtemp(join(tmpdir(), 'rel-test-'))
try {
  const f = cases[0]
  await seed(f, tmp)
  const dir = join(tmp, 'work')
  const r = await openRel(dir)
  try {
    await r.execute('CREATE TEMP VIEW code AS SELECT * FROM files')
    await assert.rejects(r.execute("UPDATE files SET content='lost';SELECT * FROM missing"))
    assert.match((await r.execute('FROM code')).text, /h<=24/)
    await assert.rejects(r.execute("INSERT INTO files VALUES ('../bad','x')"))
    await assert.rejects(r.execute("CALL bash('true')"))
    await assert.rejects(r.execute('CALL run_checks()'))
    await assert.rejects(r.execute("FROM read_text('/etc/passwd')"))
    await assert.rejects(r.execute('DELETE FROM files'))
    await symlink('main.mjs', join(dir, 'link'))
    await assert.rejects(r.execute("INSERT INTO files VALUES ('link','x')"))
    await Promise.all([
      r.execute('CREATE TABLE x AS SELECT 1 AS a'),
      r.execute('INSERT INTO x VALUES (2)'),
    ])
    const { text } = await r.execute('SELECT sum(a)::int AS n FROM x')
    assert.equal(JSON.parse(text).n, 3)
    await r.execute("UPDATE files SET content=replace(content, 'h<=24','h<24')")
    assert.ok((await verify(f, tmp)).verified)
    const ctrl = new AbortController()
    ctrl.abort()
    await assert.rejects(r.execute('SELECT 1', ctrl.signal))
  } finally {
    await r.close()
  }
  const q = await openRel(dir, { shell: true })
  try {
    await q.execute("CALL bash('echo ok; echo err >&2;exit 7')")
    assert.match((await q.execute('FROM stderr(1)')).text, /err/)
    assert.match((await q.execute('FROM stdout(1)')).text, /ok/)
    assert.match((await q.execute('FROM executions')).text, /"exit_code":7/)
  } finally {
    await q.close()
  }
  console.log('OK: state, rollback, file constraints, limits, isolated shell opt-in, output history')
} finally {
  await rm(tmp, { recursive: true, force: true })
}
for (const f of cases) {
  const d = await mkdtemp(join(tmpdir(), 'rel-seed-'))
  try {
    await seed(f, d)
    const v = await verify(f, d)
    assert.ok(!v.verified, f.id)
    assert.match(v.verifyError, /AssertionError|ENOENT|TypeError/)
    if (f.long) {
      await cp(join(import.meta.dirname, 'multi/author/reference', f.id), join(d, 'work'), {
        recursive: true,
      })
      assert.ok((await verify(f, d)).verified, f.id)
    }
  } finally {
    await rm(d, { recursive: true, force: true })
  }
}
console.log('OK: 23/23 untouched tasks rejected, 3/3 multi-file reference solutions accepted')
