export function format(latest) {
 return [...latest.values()].filter(e=>e.bin!==null).sort((a,b)=>a.item===b.item?0:a.item<b.item?-1:1).map(e=>[e.item,e.bin,e.effective]);
}
