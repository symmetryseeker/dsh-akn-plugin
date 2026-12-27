"""Download the PACE CSVs with pinned digests. Keep only derived scores and task names."""
import csv
from collections import Counter
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from hashlib import sha256, file_digest
import json
from pathlib import Path
import time
from urllib.request import Request, urlopen

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2] / ".work/study32"
REV = "274ce7b1466eee99e239ea948e3e6bf1d39ef468"
BASE = f"https://huggingface.co/datasets/Newbeing/PACE-LLMRouterBench/resolve/{REV}/data/"
SOURCES = {
    "ood_test": (200078613, "ca1a9fd464df404a7dfc6bb95b4573aa27f52ac08c5c949a4c8c571623e58cb5"),
    "id_test": (16760507, "57a29aa39af1493b6e70caf90512275d3f15a8c91d8f96957988d892c3144a6e"),
    "train": (382144456, "ca0eb168f3ce3d6b85287b8295db4ae19239a0c92ece6c9f2ffe6757627ee638")
}
NAMES = ["deepseek-r1-0528", "Qwen3-8B", "Llama-3.1-8B-Instruct",
         "DeepSeek-R1-Distill-Qwen-7B", "Qwen2.5-Coder-7B-Instruct"]


def source(split):
    length, pin = SOURCES[split]
    path = CACHE / (split + "_perf.csv")
    if not path.exists():
        tmp = path.with_suffix(".part")
        tmp.touch()
        while tmp.stat().st_size < length:
            start = tmp.stat().st_size
            end = min(start + 8*1024*1024, length) - 1
            for attempt in range(5):
                try:
                    req = Request(BASE + path.name, headers={"Range": f"bytes={start}-{end}"})
                    with urlopen(req, timeout=60) as r:
                        if r.status != 206 or r.headers.get("Content-Range") != f"bytes {start}-{end}/{length}":
                            raise ValueError("Unexpected byte range")
                        block = r.read()
                    if len(block) != end-start+1:
                        raise ValueError("Truncated response")
                    break
                except Exception:
                    if attempt == 4:
                        raise
                    time.sleep(2**attempt)
            with tmp.open("ab") as out:
                out.write(block)
        with tmp.open("rb") as fp:
            if file_digest(fp, "sha256").hexdigest() != pin:
                raise ValueError("Unexpected input digest")
        tmp.replace(path)
    with path.open("rb") as fp:
        if file_digest(fp, "sha256").hexdigest() != pin:
            raise ValueError(f"Invalid cached source {split}")
    return path


def normalize(s):
    return "".join(c for c in s.lower() if c.isalnum())


def main():
    CACHE.mkdir(exist_ok=True, parents=True)
    csv.field_size_limit(2**27)
    seen, stats, panel = set(), {}, []
    for split in SOURCES:
        totals = Counter(raw=0, prior=0, invalid=0, duplicate=0, kept=0)
        tasks = Counter()
        with source(split).open(encoding="utf-8-sig", newline="") as f:
            records = csv.DictReader(f)
            assert records.fieldnames[-5:] == [name + "_score" for name in NAMES]
            for row in records:
                totals["raw"] += 1
                task = row["dataset_name"]
                if normalize(task).startswith(("bbh", "arc", "gsm8k", "squad", "openbookqa")):
                    totals["prior"] += 1
                    continue
                q = normalize(row["query"] or "")
                try:
                    raw = [Decimal(row[name+"_score"] or "") for name in NAMES]
                except InvalidOperation:
                    raw = []
                if not q or not raw or any(not x.is_finite() or x < 0 or x > 1 for x in raw):
                    totals["invalid"] += 1
                    continue
                digest = sha256(q.encode()).digest()
                if digest in seen:
                    totals["duplicate"] += 1
                    continue
                seen.add(digest)
                scores = [int((x*1000000).to_integral_value(rounding=ROUND_HALF_UP)) for x in raw]
                assert task and all(c.isalnum() or c in "-_." for c in task)
                panel.append([split, task, *scores])
                tasks[task] += 1
                totals["kept"] += 1
        stats[split] = dict(counts=totals, tasks=dict(sorted(tasks.items())))
    with (HERE/"panel.csv").open("w", encoding="utf-8", newline="") as fp:
        out = csv.writer(fp, lineterminator="\n")
        out.writerow(["split", "task", *NAMES])
        out.writerows(panel)
    (HERE/"flow.json").write_text(json.dumps(stats, indent=2)+"\n", encoding="utf-8", newline="\n")
    print(stats)


if __name__ == "__main__":
    main()
