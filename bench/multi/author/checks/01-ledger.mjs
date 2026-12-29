import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
const load = (file) => import(pathToFileURL(join(process.env.CASE_WORK,file)).href);

const {report}=await load('main.mjs');
const e=(seq,item,revision,seen,effective,bin)=>({seq,item,revision,seen,effective,bin});
const a=e(1,'z',1,10,3,'old'), b=e(2,'a',1,11,4,'left'), c=e(3,'z',3,20,1,'new'), d=e(4,'z',2,21,5,'mid'), f=e(5,'a',2,22,1,null);
const rows=Object.freeze([d,b,f,c,a,b].map(Object.freeze));
assert.deepEqual(report(rows,0,15),{cursor:5,inventory:[['a','left',4],['z','old',3]]});
assert.deepEqual(report(rows,0,22),{cursor:5,inventory:[['z','new',1]]});
assert.deepEqual(report([c,a],0,50),{cursor:1,inventory:[['z','old',3]]});
assert.deepEqual(report([a,c],2,50),{cursor:3,inventory:[['z','new',1]]});
assert.deepEqual(report([a,b,e(3,'a',1,13,2,'tie')],0,13),{cursor:3,inventory:[['a','left',4],['z','old',3]]});
assert.deepEqual(report([],4,15),{cursor:4,inventory:[]});
