"""Optional recovery of the public PromptEval MMLU correctness-only matrix."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import json
import threading
import time

import requests

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]/".work"/"study34"
REV = "1639d5ea14c362f6964f260ae81bd903af760187"
NAME = "PromptEval/PromptEval_MMLU_correctness"
BASE = "https://huggingface.co/datasets/"+NAME+"/resolve/"+REV+"/"
local = threading.local()


def manifest():
    f = ROOT/"tree.json"
    if not f.exists():
        r = requests.get(f"https://huggingface.co/api/datasets/{NAME}/tree/{REV}",
                         params={"recursive":"true", "limit":1000}, timeout=45)
        r.raise_for_status()
        f.write_bytes(r.content)
    files = {x["path"]:x["lfs"]["oid"] for x in json.loads(f.read_bytes())
             if x["path"].endswith(".parquet")}
    assert len(files) == 855 and all(len(Path(k).parts)==2 and ".." not in k
                                    and not Path(k).is_absolute() for k in files)
    return files


def fetch(entry):
    name, digest = entry
    target = ROOT/"data"/name
    if not target.exists():
        if not hasattr(local,"session"):
            local.session = requests.Session()
        for attempt in range(6):
            try:
                r = local.session.get(BASE+name,timeout=(12,45))
                if r.status_code == 429:
                    time.sleep(int(r.headers.get("Retry-After","60")))
                r.raise_for_status()
                if sha256(r.content).hexdigest()!=digest:
                    raise ValueError("Source mismatch: "+name)
                target.parent.mkdir(parents=True,exist_ok=True)
                target.write_bytes(r.content)
                break
            except requests.RequestException:
                if attempt == 5:
                    raise RuntimeError("Download failed for "+name) from None
                time.sleep(2**attempt)
    if sha256(target.read_bytes()).hexdigest() != digest:
        raise ValueError("Invalid cache: "+name)


if __name__=="__main__":
    ROOT.mkdir(parents=True,exist_ok=True)
    with ThreadPoolExecutor(6) as pool:
        for i, _ in enumerate(pool.map(fetch,sorted(manifest().items())),1):
            if i%100==0 or i==855:
                print("verified",i,flush=True)
