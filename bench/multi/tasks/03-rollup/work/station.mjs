import {clip,sum} from './intervals.mjs';
export function stationStats(station,reservations,window){
 const capacity=sum(station.open.map(x=>clip(x,window)));
 const occupied=sum(reservations.map(r=>clip([r.start,r.end],window)));
 return {capacity,occupied};
}
