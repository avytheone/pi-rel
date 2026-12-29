export function handle(store,events,apply,beforeCommit) {
 for(const e of events) {
   const updated=apply(store.snapshot(),e);
   store.commit(updated);
   beforeCommit(e,updated);
 }
 return store.snapshot();
}
