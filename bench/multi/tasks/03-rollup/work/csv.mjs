export function toCSV(rows) {
 return ['workshop,occupied,capacity,rate',...rows.map(r=>[r.workshop,r.occupied,r.capacity,r.rate].join(','))].join('\n')+'\n';
}
