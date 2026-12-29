export function frontier(events,cursor) {
 const have=new Set(events.map(e=>e.seq));
 while(have.has(cursor+1)) cursor++;
 return cursor;
}
