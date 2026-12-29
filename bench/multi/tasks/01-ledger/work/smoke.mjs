import assert from 'node:assert/strict';
import {report} from './main.mjs';
assert.deepEqual(report([{seq:1,item:'box',revision:1,seen:10,effective:1,bin:'A'}],0,10),{cursor:1,inventory:[['box','A',1]]});
