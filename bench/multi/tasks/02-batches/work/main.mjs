import {apply} from './state.mjs';
import {handle} from './pipeline.mjs';
export function run(store,events,beforeCommit=()=>{}) {
 return handle(store,events,apply,beforeCommit);
}
