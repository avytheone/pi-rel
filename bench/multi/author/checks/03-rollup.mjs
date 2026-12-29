import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const load = (file) => import(pathToFileURL(join(process.env.CASE_WORK,file)).href);

const {buildReport,toCSV}=await load('main.mjs');
const stations=[{id:'s1',workshop:'B, "x"',open:[[0,8],[6,10],[11,12],[13,11]]},{id:'s2',workshop:'B, "x"',open:[[0,6]]},{id:'s3',workshop:'A',open:[[8,8],[20,22]]}];
const reserve=[{station:'s1',start:0,end:4},{station:'s1',start:3,end:9},{station:'s1',start:3,end:9},{station:'s1',start:9,end:8},{station:'s2',start:5,end:9},{station:'ghost',start:0,end:8}];
const initial=JSON.stringify([stations,reserve]);
const r=buildReport(stations,reserve,[2,9]);
assert.deepEqual(r,[{workshop:'A',occupied:0,capacity:0,rate:null},{workshop:'B, "x"',occupied:8,capacity:11,rate:8/11}]);
assert.equal(JSON.stringify([stations,reserve]),initial);
assert.equal(toCSV(r),'workshop,occupied,capacity,rate\nA,0,0,\n"B, ""x""",8,11,'+String(8/11)+'\n');
assert.equal(toCSV([{workshop:'two\nlines',occupied:0,capacity:1,rate:0}]),'workshop,occupied,capacity,rate\n"two\nlines",0,1,0\n');
assert.deepEqual(buildReport(stations,reserve,[9,9]).map(r=>r.rate),[null,null]);
assert.deepEqual(buildReport([],[],[1,2]),[]);
