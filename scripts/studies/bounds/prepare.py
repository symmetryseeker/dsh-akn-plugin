"""Rebuild the compact task panel. No issue text, patches or test commands are read."""
import csv
import json
import time
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path

import pyarrow.parquet as pq
import requests

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2] / ".work" / "study30"
REV = "40f164d5b8f1d249bf95a6df8b74b577fd8e519d"
HF = "846e647b9f33c0b51b739d005d13d85493c9af09"
NAMES = ("claude-4-5-haiku claude-4-5-opus claude-4-5-sonnet claude-4-6-opus "
         "deepseek-3-2 gemini-3-flash gemini-3-pro glm-5 gpt-5-2-high gpt-5-mini kimi-k2-5").split()
MANIFEST = HERE / "sources.json"
pins = json.loads(MANIFEST.read_text())["files"] if MANIFEST.exists() else {}


def fetch(name):
    path = CACHE / name
    if name == "multi.parquet":
        url = (f"https://huggingface.co/datasets/SWE-bench/SWE-bench_Multilingual/resolve/{HF}"
               "/data/test-00000-of-00001.parquet")
    else:
        url = (f"https://raw.githubusercontent.com/SWE-bench/experiments/{REV}/evaluation/"
               f"multilingual/20260213_mini-v2.0.0a0_{path.stem}/per_instance_details.json")
    if not path.exists():
        for n in range(4):
            try:
                response = requests.get(url, timeout=(12, 75))
                response.raise_for_status()
                raw = response.content
                break
            except requests.RequestException:
                if n == 3:
                    raise
                time.sleep(2 ** n)
    else:
        raw = path.read_bytes()
    info = dict(url=url, sha256=sha256(raw).hexdigest())
    if pins and info != pins[name]:
        raise ValueError(f"Source changed: {name}")
    if not path.exists():
        path.write_bytes(raw)
    return name, info


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=5) as pool:
        files = dict(pool.map(fetch, ["multi.parquet"] + [s+".json" for s in NAMES]))
    tasks = pq.read_table(CACHE / "multi.parquet", columns=["instance_id", "repo", "created_at"]).to_pylist()
    ids = {x["instance_id"] for x in tasks}
    repos = sorted({x["repo"] for x in tasks}, key=lambda r: sha256(("aen-30/"+r).encode()).digest())
    assert len(ids) == len(tasks) == 300 and len(repos) == 41
    missing, runs = {}, []
    for name in NAMES:
        scores = json.loads((CACHE / (name+".json")).read_bytes())
        assert scores and scores.keys() <= ids
        assert all(type(v["resolved"]) is bool for v in scores.values())
        missing[name] = sorted(ids - scores.keys())
        runs.append({k for k, v in scores.items() if v["resolved"]})
    MANIFEST.write_text(json.dumps(dict(files=files, missing=missing), indent=2)+"\n",
                        encoding="utf-8", newline="\n")
    with (HERE / "panel.csv").open("w", encoding="utf-8", newline="") as fp:
        out = csv.writer(fp, lineterminator="\n")
        out.writerow(["split", "repo", "created_at", "instance_id", *NAMES])
        for t in sorted(tasks, key=lambda t: (t["repo"] not in repos[:20], t["created_at"], t["instance_id"])):
            key = t["instance_id"]
            out.writerow(["history" if t["repo"] in repos[:20] else "test", t["repo"],
                          t["created_at"], key, *(int(key in s) for s in runs)])
    print("panel", len(tasks), "missing", sum(map(len, missing.values())))


if __name__ == "__main__":
    main()
