import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const f = JSON.parse(await readFile('/fixture.json'))
if (Object.hasOwn(f, 'expected'))
  assert.deepEqual(JSON.parse(await readFile('result.json', 'utf8')), f.expected)
else {
  const load = (path) => import(new URL(path, 'file:///work/'))
  const fn = new (Object.getPrototypeOf(async function () {}).constructor)(
    'assert',
    'm',
    'load',
    f.test.replaceAll('import("./calc.mjs")', 'load("./calc.mjs")'),
  )
  await fn(assert, await load('./main.mjs'), load)
}
console.log('REL_CHECK_OK')
