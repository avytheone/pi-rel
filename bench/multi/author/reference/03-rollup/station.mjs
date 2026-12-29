import {clip,sum,union} from './intervals.mjs';
export function stationStats(station,reservations,window){
 const open=union(station.open.map(x=>clip(x,window)));
 const used=union(open.flatMap(op=>reservations.map(r=>clip([r.start,r.end],op))));
 return {capacity:sum(open),occupied:sum(used)};
}
