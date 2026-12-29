export function snapshot(events,asOf) {
 const latest=new Map();
 for (const e of events) {
   if(e.seen>asOf) continue;
   const before=latest.get(e.item);
   if(!before||e.revision>before.revision||(e.revision===before.revision&&e.seq<before.seq)) latest.set(e.item,e);
 }
 return latest;
}
