# Correct the workshop utilization report
Keep `buildReport(stations,reservations,window)` and `toCSV(rows)` in main.mjs. Stations are `{id,workshop,open}` and reservations `{station,start,end}`, open is a list of intervals as in the window [start,end]. All input times are integer minutes. Treat as half-open intervals. Ignore empty or reversed intervals, unknown stations and reservations outside the station's open times. Do not mutate inputs.
- Per station, capacity is the union of open intervals inside the report window. Occupied time is the union of reservations intersected with that capacity. Never count the same station-minute twice. Different stations are additive.
- Return one row per workshop including zero-capacity ones, sorted lexicographically by workshop. Fields: `{workshop, occupied, capacity, rate}`, rate occupied/capacity (number), or null for zero capacity.
- `toCSV` emits header workshop,occupied,capacity,rate and LF including a final LF. Escape commas, quotes and newlines in workshop labels per CSV quoting rules, and render null rate as an empty field; otherwise use JS String(rate).
- `node smoke.mjs` checks the simple case. No dependencies.
