export function apply(state,event) {
 const k=event.group;
 return {seen:[...state.seen,event.id],totals:{...state.totals,[k]:(Object.hasOwn(state.totals,k)?state.totals[k]:0)+event.delta}};
}
