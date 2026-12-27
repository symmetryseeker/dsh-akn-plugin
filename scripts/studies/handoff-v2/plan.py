"""Pin two public splits and freeze a small matched experiment before inference."""
from pathlib import Path
from urllib.request import urlopen
from datetime import datetime, timezone
import hashlib, json, re, sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2] / ".work" / "study02"
DATA = ROOT / "data"
SEED = "aen-handoff-02-20261226"
MODELS = ["qwen2.5-14B", "qwen3-32b"]
SOURCES = {
    "math.jsonl": ("https://raw.githubusercontent.com/openai/grade-school-math/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/data/test.jsonl",
                   "3730d312f6e3440559ace48831e51066acaca737f6eabec99bccb9e4b3c39d14"),
    "squad-st.json": ("https://rajpurkar.github.io/SQuAD-explorer/dataset/dev-v2.0.json",
                      "80a5225e94905956a6446d296ca1093975c4d3b3260f1d6c8f68bc2ab77182d8"),
    "math-ref.py": ("https://raw.githubusercontent.com/openai/grade-school-math/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/dataset.py",
                    "c22b81bccaaebfd1123be296e8b3c3dca3ddc704c46b70bf4a50603bb627e197"),
    "squad-ref.py": ("https://raw.githubusercontent.com/huggingface/evaluate/main/metrics/squad_v2/compute_score.py",
                     "a15fd71be3bc594a0a7efba3e070a25e984d75ed3a135663a75bc5c6e4cf57c8")
}

def digest(b):
    return hashlib.sha256(b).hexdigest()

def rank(s):
    return digest((SEED+"|"+s).encode())

def encode(x):
    return (json.dumps(x, ensure_ascii=False, separators=(",", ":"))+"\n").encode()

def sources(fetch=False):
    DATA.mkdir(parents=True, exist_ok=True)
    for name,(url,pin) in SOURCES.items():
        p = DATA / name
        if not p.exists() and fetch:
            with urlopen(url,timeout=75) as stream:
                raw = stream.read()
            if digest(raw) != pin:
                raise ValueError("Upstream digest changed for "+name)
            p.write_bytes(raw)
        if digest(p.read_bytes()) != pin:
            raise ValueError("Wrong file: "+name)

def select():
    jobs, gold = [], {}
    math = [json.loads(line) for line in (DATA/"math.jsonl").read_bytes().splitlines()]
    docs = json.loads((DATA/"squad-st.json").read_bytes())["data"]
    assert len(math)==1319 and len(docs)==35
    choices=[]
    for i,x in enumerate(math):
        q=x["question"].strip()
        m=re.search(r"(?<=[.!?])\s+([^.?!]+\?)$",q)
        if m:
            choices.append((rank("math/"+str(i)),i,q[:m.start()],m[1]))
    for _,i,context,query in sorted(choices)[:32]:
        key=f"g{i:04}"
        jobs.append(dict(id=key,suite="gsm8k",source=context,query=query))
        gold[key]=dict(index=i,stratum="math",answers=[math[i]["answer"].split("#### ")[-1].strip().replace(",","")])
    for i,a in enumerate(sorted(docs,key=lambda a:rank(a["title"]))[:32]):
        impossible=bool(i%2)
        eligible=[(rank(q["id"]),p["context"],q) for p in a["paragraphs"] for q in p["qas"]
                  if q["is_impossible"]==impossible]
        _,context,q=min(eligible)
        key=q["id"]
        jobs.append(dict(id=key,suite="squad2",source=context,query=q["question"]))
        gold[key]=dict(article=a["title"],stratum="without" if impossible else "with",
                       answers=[x["text"] for x in q["answers"]])
    assert len(gold)==64 and len({x["source"] for x in jobs})==64
    return sorted(jobs,key=lambda x:rank(x["id"])),gold,len(choices)

def make():
    jobs,gold,n=select()
    plan=dict(version="aen.handoff.public/2",seed=SEED,models=MODELS,rounds=3,
        eligibleMath=n,sources=SOURCES,arms={"V":"verbatim only", "S":"model note only",
        "P":"verbatim with the same note marked advisory"},writers="Each writer once per item; shared across recipients and rounds.",
        design="One V per item/receiver/round, one S and P per item/writer/receiver/round. No history. English prompts.",
        scoring="Primary P minus S on GSM8K numeric exact via first #### and SQuAD2 max normalized span exact. Explicit NO_ANSWER maps to empty. Fail/blank/truncated = 0. Secondary token F1, V contrasts and same/cross.",
        inference="Average paired cells per item. 10000 percentile bootstrap draws over items stratified by answerability. Two-sided exact paired sign flips of item effects, Holm for two primary tests. Exploratory subset, not leaderboard.",
        service="30s timeout. One retry for transient errors only. Resume by id. Pause on authentication errors or 4 consecutive service failures per model. No retry for wrong, blank or truncated replies.",
        maxRows=2048,maxAttempts=4096,temperature=0.5,caps={"write":144,"gsm8k":48,"squad2":64},
        runner=digest((HERE/"request.mjs").read_bytes().replace(b"\r\n",b"\n")),
        answersHash=digest(encode(gold)),jobs=jobs)
    return plan,gold

def freeze():
    sources("--fetch" in sys.argv)
    plan,gold=make()
    for file,raw in [("gold.json",encode(gold)),("plan.json",encode(plan))]:
        p=ROOT/file
        if p.exists():
            if p.read_bytes()!=raw:
                raise ValueError("Refusing to replace "+file)
        else:
            p.write_bytes(raw)
    pin=digest(encode(plan))
    stamp=ROOT/"freeze.json"
    if not stamp.exists():
        stamp.write_bytes(encode(dict(plan=pin,utc=datetime.now(timezone.utc).isoformat())))
    assert json.loads(stamp.read_bytes())["plan"]==pin
    print("Frozen",pin,plan["eligibleMath"],"eligible math items;",len(plan["jobs"]),"selected across both datasets")

if __name__=="__main__":
    freeze()
