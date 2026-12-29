export function frontier(events,cursor) {
 return Math.max(cursor,...events.map(e=>e.seq));
}
