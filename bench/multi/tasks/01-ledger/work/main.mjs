import {frontier} from './feed.mjs';
import {snapshot} from './snapshot.mjs';
import {format} from './format.mjs';
export function report(events,checkpoint=0,asOf=Infinity) {
 const cursor=frontier(events,checkpoint);
 return {cursor,inventory:format(snapshot(events.filter(e=>e.seq<=cursor),asOf))};
}
