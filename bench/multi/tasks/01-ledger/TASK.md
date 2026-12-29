# Replay a workshop's item movements
The public entry point is `report(events, checkpoint, asOf)` in `main.mjs`. Return `{cursor, inventory}`. An event is `{seq, item, revision, seen, effective, bin}`, with `bin: null` representing deletion. Sequence identifies a delivery. The feed may be shuffled, repeat identical deliveries, or include a sequence gap.
- From the union of the supplied events, replay through the last contiguous sequence after checkpoint. A gap stops progress. Cursor records delivery regardless of observation cutoff.
- Earlier events at or below checkpoint are still history and may be supplied. Include that history, but do not consider records after the contiguous frontier. For inventory include only records with seen <= asOf, then take the highest revision for each item (ties: smallest seq). A deletion wins like any other revision and omits the item.
- Inventory is a sorted array of [item, bin, effective] triples, ascending lexicographic by item. Do not mutate caller data, and preserve exports of main.mjs.
- `node smoke.mjs` runs a small public check. No dependencies.
