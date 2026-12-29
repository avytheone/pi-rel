import { DuckDBInstance, StatementType } from '@duckdb/node-api'
import { readdir, readFile, writeFile, rename, rm, lstat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const exec = promisify(execFile)
const cap = 24000
const cut = (s) => (s.length <= cap ? s : s.slice(0, cap) + '\n[truncated]')
const valid = (p) => typeof p === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,199}$/.test(p)
const allowed = new Set([
  'SELECT',
  'UPDATE',
  'INSERT',
  'CREATE',
  'CREATE_FUNC',
  'DELETE',
  'DROP',
  'EXPLAIN',
  'ALTER',
  'MERGE_INTO',
])
const snapshot = async (dir) => {
  const files = new Map()
  let bytes = 0
  for (const f of await readdir(dir, { withFileTypes: true })) {
    if (!f.isFile() || !valid(f.name)) continue
    const path = join(dir, f.name)
    const st = await lstat(path)
    if (!st.isFile() || st.size > 512 * 1024) continue
    const buf = await readFile(path)
    if (buf.includes(0) || !Buffer.from(buf.toString()).equals(buf)) continue
    if ((bytes += buf.length) > 4 * 1024 * 1024 || files.size >= 256)
      throw Error('Use a small, flat task directory')
    files.set(f.name, buf.toString())
  }
  return files
}

export async function runProcess(dir, command, signal) {
  const args = command === null ? [process.execPath, ['smoke.mjs']] : ['/bin/bash', ['-c', command]]
  try {
    const r = await exec(...args, {
      cwd: dir,
      signal,
      timeout: 5000,
      maxBuffer: 128 * 1024,
      encoding: 'utf8',
      env: { PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: dir },
    })
    return { exit_code: 0, stdout: r.stdout, stderr: r.stderr }
  } catch (e) {
    if (signal?.aborted) throw e
    return {
      exit_code: Number.isInteger(e.code) ? e.code : -1,
      stdout: e.stdout || '',
      stderr: e.stderr || e.message,
    }
  }
}

export async function openRel(dir, { smoke = false, shell = false } = {}) {
  const db = await DuckDBInstance.create(':memory:', {
    enable_external_access: 'false',
    allow_unsigned_extensions: 'false',
    threads: '2',
    memory_limit: '128MB',
    max_temp_directory_size: '0B',
  })
  const c = await db.connect()
  const run = async (s, p) => {
    const r = await c.run(s, p)
    r.closeSync()
  }
  const rows = async (s) => {
    const r = await c.run(s)
    try {
      return await r.getRowsJS()
    } finally {
      r.closeSync()
    }
  }
  const close = () => {
    c.closeSync()
    db.closeSync()
  }
  let prior = new Map()
  async function refresh() {
    const next = await snapshot(dir)
    await run('DELETE FROM files')
    for (const [path, text] of next) await run('INSERT INTO files VALUES (?,?)', [path, text])
    prior = next
  }
  try {
    await run(`SET lock_configuration=true;
      CREATE TABLE files(path VARCHAR PRIMARY KEY, content VARCHAR NOT NULL);
      CREATE TABLE executions(id INTEGER, command VARCHAR, exit_code INTEGER, stdout VARCHAR, stderr VARCHAR);
      CREATE MACRO stdout(n) AS TABLE SELECT unnest(string_split(stdout,chr(10))) AS line FROM executions WHERE id=n;
      CREATE MACRO stderr(n) AS TABLE SELECT unnest(string_split(stderr,chr(10))) AS line FROM executions WHERE id=n;`)
    await refresh()
  } catch (e) {
    close()
    throw e
  }
  let seq = 0
  async function query(sql, signal) {
    signal?.throwIfAborted()
    const check = /^\s*call\s+run_checks\s*\(\s*\)\s*;?\s*$/i.test(sql)
    const bash = sql.match(/^\s*call\s+bash\s*\(\s*'((?:[^']|'')*)'\s*\)\s*;?\s*$/i)
    if (check || bash) {
      if (check ? !smoke : !shell) throw Error('Command unavailable in this arm')
      const command = check ? null : bash[1].replaceAll("''", "'")
      const r = await runProcess(dir, command, signal)
      const id = ++seq
      await refresh()
      await run('INSERT INTO executions VALUES (?,?,?,?,?)', [
        id,
        command ?? 'node smoke.mjs',
        r.exit_code,
        r.stdout,
        r.stderr,
      ])
      return { text: cut(JSON.stringify({ id, ...r })), shell: !!bash, check, exit: r.exit_code }
    }
    const abort = () => c.interrupt()
    const timer = setTimeout(abort, 6000)
    signal?.addEventListener('abort', abort)
    const staged = []
    let committed = false
    try {
      const parsed = await c.extractStatements(sql)
      if (!parsed.count || parsed.count > 32) throw Error('Use 1..32 statements')
      await run('BEGIN')
      let text = ''
      for (let i = 0; i < parsed.count; i++) {
        signal?.throwIfAborted()
        const p = await parsed.prepare(i)
        try {
          const type = StatementType[p.statementType]
          if (!allowed.has(type)) throw Error('Unsupported statement ' + type)
          const result = await p.run()
          try {
            let n = 0
            for await (const chunk of result.yieldRowObjectJson()) {
              for (const row of chunk) {
                if (n++ >= 250 || text.length >= cap) break
                text += JSON.stringify(row) + '\n'
              }
              if (n >= 250 || text.length >= cap) {
                text += '[row limit]\n'
                break
              }
            }
            if (!n) text += type + ' OK (0 result rows)\n'
          } finally {
            result.closeSync()
          }
        } finally {
          p.destroySync()
        }
      }
      const current = new Map(await rows('SELECT path,content FROM files'))
      for (const k of prior.keys())
        if (!current.has(k)) throw Error('Do not delete/rename existing files')
      if (current.size > 256) throw Error('Too many files')
      let total = 0
      for (const [k, v] of current) {
        if (
          !valid(k) ||
          typeof v !== 'string' ||
          v.includes('\0') ||
          Buffer.byteLength(v) > 524288 ||
          (total += Buffer.byteLength(v)) > 4194304
        )
          throw Error('Invalid flat filename, type or size')
        if (prior.get(k) === v) continue
        const target = join(dir, k)
        const st = await lstat(target).catch((e) => {
          if (e.code !== 'ENOENT') throw e
        })
        if (
          st
            ? !st.isFile() || !prior.has(k) || (await readFile(target, 'utf8')) !== prior.get(k)
            : prior.has(k)
        )
          throw Error('File changed or unavailable: ' + k)
        const tmp = join(dir, '.rel-' + randomUUID())
        staged.push([tmp, target, k])
        await writeFile(tmp, v, { flag: 'wx', mode: st?.mode ?? 0o600 })
      }
      signal?.throwIfAborted()
      await run('COMMIT')
      committed = true
      for (const [tmp, target] of staged) await rename(tmp, target)
      prior = current
      return { text: cut(text.trim()), written: staged.map((x) => x[2]), statements: parsed.count }
    } catch (e) {
      if (!committed) await run('ROLLBACK').catch(() => {})
      else await refresh()
      throw e
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      for (const [tmp] of staged) await rm(tmp, { force: true })
    }
  }
  let tail = Promise.resolve()
  return {
    execute(sql, signal) {
      const p = tail.then(() => query(sql, signal))
      tail = p.catch(() => {})
      return p
    },
    async close() {
      await tail
      close()
    },
  }
}
