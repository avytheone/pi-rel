// snapshot may return the live state. commit replaces it with a deep copy.
export function createStore(initial={seen:[],totals:{}}) {
 let state=structuredClone(initial);
 return {snapshot:()=>state,commit:next=>{state=structuredClone(next);}};
}
