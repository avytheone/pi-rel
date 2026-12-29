import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const load = (file) => import(pathToFileURL(join(process.env.CASE_WORK,file)).href);

const {run}=await load('main.mjs');
const {createStore}=await load('store.mjs');
const a={id:'1',group:'wood',delta:2},b={id:'2',group:'wood',delta:-1},c={id:'3',group:'iron',delta:0};
const s=createStore();const hook=[];const original=s.snapshot();
assert.throws(()=>run(s,[a,b,c],(e,next)=>{hook.push(e.id);if(e.id==='2'){assert.deepEqual(next.totals,{wood:1});throw new Error('interrupted');}}),/interrupted/);
assert.deepEqual(hook,['1','2']);
assert.deepEqual(original,{seen:[],totals:{}});
assert.deepEqual(s.snapshot(),{seen:['1'],totals:{wood:2}});
const retried=[];
assert.deepEqual(run(s,[{...a,delta:90},b,c,b],e=>retried.push(e.id)),{seen:['1','2','3'],totals:{wood:1,iron:0}});
assert.deepEqual(retried,['2','3']);
assert.deepEqual(run(s,[]),{seen:['1','2','3'],totals:{wood:1,iron:0}});
assert.deepEqual(run(createStore(),[{id:'4',group:'toString',delta:7}]),{seen:['4'],totals:{toString:7}});
