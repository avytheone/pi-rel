// Handwritten engine regression tests, never exposed to the model.
import { cases, seed, verify } from './trial.mjs'
import { openRel } from '../src/engine.mjs'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const scripts = {
  '16-union': `WITH lines AS (SELECT trim(unnest(string_split(content,chr(10)))) AS x FROM files)
 SELECT to_json(list(DISTINCT x ORDER BY x)) FROM lines WHERE x<>''`,
  '17-inventory': `WITH items AS (
 SELECT j.key sku,j.value::int qty FROM files, json_each(content) j WHERE files.path='stock.json'
 UNION ALL
 SELECT j.value->>0,j.value[1]::int FROM files, json_each(content) j WHERE files.path='deltas.json'
 ), total AS (SELECT sku,sum(qty) qty FROM items GROUP BY sku HAVING sum(qty)<>0)
 SELECT json_group_object(sku,qty) FROM total`,
  '18-snapshot': `WITH events AS (SELECT unnest(from_json(content,
 '[{"id":"VARCHAR","seen":"INT","effective":"INT","revision":"INT","deleted":"BOOLEAN","value":"INT"}]'),recursive:=true) FROM files),
 latest AS (SELECT * FROM events WHERE seen<=20 AND effective<15
 QUALIFY row_number() OVER(PARTITION BY id ORDER BY revision DESC)=1)
 SELECT to_json(list(value ORDER BY id)) FROM latest WHERE NOT coalesce(deleted,false)`,
  '19-log-rollup': `WITH lines AS (SELECT unnest(string_split(content,chr(10))) line FROM files),
 counts AS (SELECT line::JSON->>'svc' AS svc,count(*) n FROM lines
 WHERE (try_cast(line AS JSON)->>'status')::int>=500 GROUP BY svc)
 SELECT json_group_object(svc,n) FROM counts`,
  '20-monthly': `WITH p AS (
 SELECT j.value->>0 AS name,j.value[1]::int lo,j.value[2]::int hi FROM files,json_each(content) j WHERE files.path='periods.json'
 ), e AS (
 SELECT j.value[1]::int t,j.value[2]::int v FROM files,json_each(content) j WHERE files.path='entries.json'
 QUALIFY row_number() OVER (PARTITION BY j.value->>0 ORDER BY j.key::int)=1
 ), totals AS (SELECT p.name,coalesce(sum(v),0) n FROM p LEFT JOIN e ON t>=lo AND t<hi GROUP BY p.name)
 SELECT json_group_object(name,n) FROM totals`,
}
for (const [id, sql] of Object.entries(scripts)) {
  const f = cases.find((x) => x.id === id),
    tmp = await mkdtemp(join(tmpdir(), 'rel-data-'))
  await seed(f, tmp)
  const db = await openRel(join(tmp, 'work'))
  try {
    await db.execute(`INSERT INTO files SELECT 'result.json', * FROM (${sql})`)
    const r = await verify(f, tmp)
    assert.ok(r.verified, r.verifyError)
    console.log(id, 'OK')
  } finally {
    await db.close()
    await rm(tmp, { recursive: true, force: true })
  }
}
