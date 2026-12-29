"""Build a portable, ID-free comparison. Only infrastructure failures may be replaced."""

import argparse, json, csv, statistics, collections
from pathlib import Path

A = ["bash", "codemode", "sql"]
p = argparse.ArgumentParser()
p.add_argument("out", type=Path)
p.add_argument("runs", type=Path, nargs="+")
p.add_argument("--repeat", type=Path, nargs="+", default=[])
opts = p.parse_args()
out = opts.out
out.mkdir(parents=True, exist_ok=True)


def rows(d, file):
    path = d / (file + ".jsonl")
    return (
        [json.loads(x) for x in path.read_text().splitlines() if x]
        if path.exists()
        else []
    )


def read(d, name):
    return json.loads((d / (name + ".json")).read_text())


def write(name, v):
    (out / (name + ".json")).write_text(
        json.dumps(v, ensure_ascii=False, indent=2) + "\n"
    )


def csvfile(name, v):
    if not v:
        return
    with (out / (name + ".csv")).open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(v[0]))
        w.writeheader()
        w.writerows(v)


settings = []
attempts = []
logs = []
picked = {}
charges = set()
order = []
for idx, d in enumerate(opts.runs + opts.repeat, 1):
    round_id = 1 if idx <= len(opts.runs) else 2
    cfg = read(d, "settings")
    assert cfg["model"] == "openai/gpt-6.3-astra" and cfg["effort"] == "high"
    settings.append(cfg)
    ledger = rows(d, "ledger")
    byid = {r["responseId"]: r for r in rows(d, "charges")}
    usage = collections.defaultdict(list)
    for e in ledger:
        rid = e.get("responseId")
        c = byid.get(rid, {})
        if rid:
            assert rid not in charges
            charges.add(rid)
        if c.get("model"):
            assert c["model"] == cfg["model"]
        if e.get("reportedModel"):
            assert cfg["model"] in e["reportedModel"]
        usage[e["job"]].append(e)
        e["rub"] = c.get("chargedRub", e.get("reportedCost"))
        e["billing"] = (
            "generation" if c else "stream" if e["rub"] is not None else "unknown"
        )
        e.pop("responseId", None)
        logs.append(dict(batch=idx, round_id=round_id, **e))
    for t in rows(d, "results"):
        es = usage.pop(t["id"], [])
        ident = str(round_id) + " · " + t["id"]
        tag = str(round_id) + " · " + t["case"]
        if tag not in order:
            order.append(tag)
        assert all(e["tool"] == t["arm"] and e["effort"] == "high" for e in es)
        if t.get("onlyTool"):
            assert t["onlyTool"] == t["arm"]
        no_run = (
            not es
            or t.get("stop")
            in ("transport", "budget", "protocol", "upstream", "calibration")
            or any(e.get("error") for e in es)
        )
        tools = [e for e in t["tools"] if e["name"] == t["arm"]]
        b = dict(
            batch=idx,
            round_id=round_id,
            case=t["case"],
            tag=tag,
            group=t["group"],
            arm=t["arm"],
            verified=t["verified"],
            finished=t["finished"],
            usable=not no_run,
            stop=t.get("stop") or t.get("stopReason") or str(t["exit"]),
            requests=len(es),
            tools=len(tools),
            errors=sum(x["error"] for x in tools),
            nested=len(t["tools"]) - len(tools),
            input=sum(e.get("input") or 0 for e in es),
            cached=sum(e.get("read") or 0 for e in es),
            output=sum(e.get("output") or 0 for e in es),
            reasoning=sum(e.get("reasoning") or 0 for e in es),
            seconds=round(t["seconds"], 3),
            rub=round(sum(e.get("rub") or 0 for e in es), 10),
        )
        if ident in picked and picked[ident]["usable"]:
            raise ValueError("Duplicate measured attempt " + ident)
        tr = {
            **b,
            "calls": t["calls"],
            "answer": t.get("answer", ""),
            "events": t["tools"],
            "check": t.get("verifyError", ""),
            "failure": t.get("protocolError")
            or next((e["error"] for e in es if "error" in e), t.get("error", "")),
        }
        attempts.append(tr)
        picked[ident] = tr
    if usage:
        raise ValueError("Missing result row for " + str(list(usage)))
full = [k for k in order if all(picked.get(k + "-" + a, {}).get("usable") for a in A)]
comp = [picked[k + "-" + a] for k in full for a in A]


def summary(group, items, a):
    v = [r for r in items if r["arm"] == a]
    assert v
    s = {
        k: sum(r[k] for r in v)
        for k in (
            "verified",
            "finished",
            "requests",
            "tools",
            "errors",
            "input",
            "cached",
            "output",
            "reasoning",
            "rub",
        )
    }
    s["rub"] = round(s["rub"], 8)
    s["rub_per_pass"] = round(s["rub"] / s["verified"], 4) if s["verified"] else None
    return dict(
        group=group,
        arm=a,
        n=len(v),
        **s,
        median_sec=round(statistics.median(r["seconds"] for r in v), 2),
    )


table = []
flags = {
    (e["round_id"], e["job"].rsplit("-", 1)[0])
    for e in logs
    if (e.get("output") or 0) >= 1000 and not e.get("error")
}
for phase in (0, 1, 2):
    selection = [r for r in comp if phase == 0 or r["round_id"] == phase]
    for group, items in [
        ("all", selection),
        ("short", [r for r in selection if r["group"] != "multi"]),
        ("multi", [r for r in selection if r["group"] == "multi"]),
        ("source", [r for r in selection if r["group"] not in ("data", "multi")]),
        ("data", [r for r in selection if r["group"] == "data"]),
        ("trim", [r for r in selection if (r["round_id"], r["case"]) not in flags]),
    ]:
        if items:
            table.extend(dict(phase=phase, **summary(group, items, a)) for a in A)
meta = {
    "flags": [str(i) + " · " + k for i, k in sorted(flags)],
    "paired": full,
    "unpaired": [k for k in order if k not in full],
    "total_rub": round(sum(e.get("rub") or 0 for e in logs), 8),
    "measured_rub": round(sum(r["rub"] for r in comp), 8),
    "requests": len(logs),
    "reconciled": sum(e["billing"] == "generation" for e in logs),
    "unknown": sum(e["billing"] == "unknown" for e in logs),
    "aborted": sum(not x["usable"] for x in attempts),
}
write("summary", {"meta": meta, "groups": table})
write("settings", settings)
write("traces", attempts)
(out / "usage.jsonl").write_text(
    "".join(json.dumps(e, ensure_ascii=False) + "\n" for e in logs)
)
csvfile("groups", table)
csvfile(
    "runs",
    [
        {
            k: v
            for k, v in t.items()
            if k not in ("calls", "answer", "events", "check", "failure")
        }
        for t in attempts
    ],
)
if (Path(__file__).with_name("template.html")).exists():
    data = json.dumps(
        {"meta": meta, "traces": attempts, "groups": table}, ensure_ascii=False
    ).replace("<", r"\u003c")
    (out / "Rel-Astra.html").write_text(
        Path(__file__).with_name("template.html").read_text().replace("/*DATA*/", data)
    )
print(meta)
for s in table:
    if (
        s["group"] == "all"
        or s["phase"] == 0
        and s["group"] in ("multi", "data", "trim")
    ):
        print(
            s["phase"],
            s["group"],
            s["arm"],
            s["verified"],
            "/",
            s["n"],
            s["requests"],
            s["tools"],
            s["errors"],
            s["input"],
            s["cached"],
            s["output"],
            round(s["rub"], 2),
        )
