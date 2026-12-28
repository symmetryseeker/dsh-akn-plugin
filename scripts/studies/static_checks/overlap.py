"""Optional question overlap check with the archived study 32 OOD prompt list."""
import csv
from hashlib import file_digest
from pack import CACHE,load


def normalize(s):
    return "".join(c for c in s.lower() if c.isalnum())


if __name__=="__main__":
    path = CACHE.parent/"study32"/"ood_test_perf.csv"
    with path.open("rb") as f:
        assert file_digest(f,"sha256").hexdigest()=="ca1a9fd464df404a7dfc6bb95b4573aa27f52ac08c5c949a4c8c571623e58cb5"
    csv.field_size_limit(200000000)
    with path.open(encoding="utf-8-sig") as f:
        rows = [normalize(row["query"]) for row in csv.DictReader(f)
                if "livecode" in row["dataset_name"].lower()]
    archive = " ".join(rows)
    prompts = [normalize(p["question_content"]) for p in load("problems.json")]
    assert min(map(len,prompts))>0
    hits = sum(p in archive for p in prompts)
    assert hits==len(prompts)==880
    print(hits,"normalized task bodies occur in",len(rows),"study 32 source prompts")
