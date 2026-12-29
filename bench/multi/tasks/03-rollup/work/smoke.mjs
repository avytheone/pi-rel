import assert from 'node:assert/strict';import {buildReport} from './main.mjs';
assert.deepEqual(buildReport([{id:'s',workshop:'A',open:[[0,4]]}],[{station:'s',start:1,end:2}],[0,4]),[{workshop:'A',occupied:1,capacity:4,rate:.25}]);
