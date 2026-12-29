export function group(values) {
 const map=new Map();
 for(const r of values){
   const a=map.get(r.workshop)??{workshop:r.workshop,occupied:0,capacity:0};
   a.occupied+=r.occupied; a.capacity+=r.capacity;
   map.set(r.workshop,a);
 }
 return [...map.values()].sort((a,b)=>a.workshop===b.workshop?0:a.workshop<b.workshop?-1:1).map(r=>({...r,rate:r.capacity===0?null:r.occupied/r.capacity}));
}
