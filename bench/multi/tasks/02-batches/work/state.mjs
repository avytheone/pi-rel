export function apply(state,event) {
 const k=event.group;
 state.totals[k]=(state.totals[k]??0)+event.delta;
 state.seen.push(event.id);
 return state;
}
