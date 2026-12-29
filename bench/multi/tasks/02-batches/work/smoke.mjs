import assert from 'node:assert/strict';import {run} from './main.mjs';import {createStore} from './store.mjs';
import {work} from './example.mjs';
assert.deepEqual(run(createStore(),work),{seen:['t1','t2'],totals:{wood:1}});
