export function group(values) {
 const map=new Map();
 for(const r of values){
   const a=map.get(r.workshop)??{workshop:r.workshop,occupied:0,capacity:0};
   a.occupied+=r.occupied; a.capacity+=r.capacity;
   map.set(r.workshop,a);
 }
 return [...map.values()].map(r=>({...r,rate:r.occupied/r.capacity}));
}
