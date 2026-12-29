export function snapshot(events,asOf) {
 const latest=new Map();
 for(const row of events) if(row.effective<=asOf) latest.set(row.item,row);
 return latest;
}
