export function format(latest) {
 return [...latest.values()].filter(e=>e.bin!==null).map(e=>[e.item,e.bin,e.effective]);
}
