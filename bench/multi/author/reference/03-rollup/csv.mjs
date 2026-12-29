const field=s=>/[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s;
export function toCSV(rows) {
 return ['workshop,occupied,capacity,rate',...rows.map(r=>[field(r.workshop),r.occupied,r.capacity,r.rate??''].join(','))].join('\n')+'\n';
}
