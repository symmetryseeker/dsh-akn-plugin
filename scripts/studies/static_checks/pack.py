"""Optional source reconstruction in CPython 3.12, reference version 3.12.0."""
import csv
from hashlib import file_digest
import json
from pathlib import Path
import sys

from rules import select

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2]/".work/study37"
REV = "79837278b7c58c64a17c90936207db25f977f414"
SOURCES = {
    "problems.json":"249962cce480a0fec60ca4f3484d05a4a8994b179efebc83386435e82cc5c510",
    "all_outputs.json":"b8fa8293294ed03c607e4c0d861b50203bd6aee395414d8f5d9d7e9a7853acc9"
}


def load(name):
    path = CACHE/name
    with path.open("rb") as f:
        assert file_digest(f, "sha256").hexdigest() == SOURCES[name]
    return json.loads(path.read_bytes())


def main():
    assert sys.version_info[:2] == (3,12)
    problems, outputs = map(load, SOURCES)
    assert len({q["question_id"] for q in problems}) == len(problems) == 880
    included, excluded = [], []
    for m,rows in sorted(outputs.items()):
        assert len(rows)==880
        sizes = {len(r["code_list"]) for r in rows}
        assert sizes in ({10},{1})
        assert all(len(row["pass1_list"]) in sizes for row in rows)
        (included if sizes == {10} else excluded).append(m)
    assert len(included)==16 and len(excluded)==6
    checks, labels = [], []
    for k,q in enumerate(problems):
        site = q["url"].split("/")[2]
        for j,m in enumerate(included):
            row = outputs[m][k]
            a,b,known,n,ok = select(row["code_list"],site=="leetcode.com")
            checks.append([q["question_id"],q["contest_date"][:10],site,q["difficulty"],j,a,b,known,n,ok])
            assert all(type(x)==bool for x in row["pass1_list"])
            labels.append([q["question_id"],j,"".join(str(int(x)) for x in row["pass1_list"])])
        if k%100==99:
            print("processed",k+1,flush=True)
    meta = dict(revision=REV,sha256=SOURCES,models=included,excluded=excluded)
    for name, rows, header in [
        ("checks",checks,"id date host level model first central supported parsed compliant"),
        ("verdicts",labels,"id model passMask")]:
        path = HERE/(name+".csv")
        with path.open("w",encoding="utf8",newline="") as fp:
            w = csv.writer(fp,lineterminator="\n")
            w.writerow(header.split())
            w.writerows(rows)
        with path.open("rb") as fp:
            meta[name] = file_digest(fp,"sha256").hexdigest()
    (HERE/"source.json").write_text(json.dumps(meta,indent=2)+"\n",encoding="utf8",newline="\n")


if __name__=="__main__":
    main()
