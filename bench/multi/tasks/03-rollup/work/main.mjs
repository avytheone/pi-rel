import {stationStats} from './station.mjs';import {group} from './workshops.mjs';
export {toCSV} from './csv.mjs';
export function buildReport(stations,reservations,window){
 return group(stations.map(s=>({workshop:s.workshop,...stationStats(s,reservations.filter(r=>r.station===s.id),window)})));
}
