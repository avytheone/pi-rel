export function handle(store,events,apply,beforeCommit) {
 for(const e of events) {
   const current=store.snapshot();
   if(current.seen.includes(e.id)) continue;
   const updated=apply(current,e);
   beforeCommit(e,updated);
   store.commit(updated);
 }
 return store.snapshot();
}
