"""Optional public reconstruction. Download only the data and model files in refs.json."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha1,sha256
from pathlib import Path
import json
import time
import requests

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2]/".work"/"study43"
REFS = json.loads((HERE/"refs.json").read_bytes())


def verify(path,info):
    size,pin = info
    if not path.exists() or path.stat().st_size!=size:
        return False
    data = path.read_bytes()
    if len(pin)==64:
        return sha256(data).hexdigest()==pin
    return sha1(b"blob "+str(size).encode()+b"\0"+data).hexdigest()==pin


def block(job):
    url,out,start,end = job
    if out.exists() and out.stat().st_size==end-start+1:
        return
    for attempt in range(5):
        try:
            headers = {"Range":f"bytes={start}-{end}"} if end>=2**20 else {}
            r=requests.get(url,params={"part":start,"attempt":attempt},headers=headers,timeout=(15,95))
            if r.status_code in (200,206) and len(r.content)==end-start+1:
                out.write_bytes(r.content)
                return
        except requests.RequestException:
            pass
        time.sleep(2**attempt)
    raise RuntimeError("Download failed for "+url)


def main():
    jobs,targets = [],[]
    for code,ref in REFS.items():
        root = "https://huggingface.co/"+("" if ref["model"] else "datasets/")
        for name,info in ref["files"].items():
            path = CACHE/code/name
            if verify(path,info):
                continue
            path.parent.mkdir(parents=True,exist_ok=True)
            url = root+ref["repo"]+"/resolve/"+ref["revision"]+"/"+name
            parts = []
            step = 8*1024*1024
            for start in range(0,info[0],step):
                dst = path.with_name(path.name+f".block{start}")
                jobs.append((url,dst,start,min(start+step,info[0])-1))
                parts.append(dst)
            targets.append((path,info,parts))
    with ThreadPoolExecutor(6) as pool:
        futures = [pool.submit(block,j) for j in jobs]
        for path,info,parts in targets:
            for _ in parts:
                futures.pop(0).result()
            path.write_bytes(b"".join(x.read_bytes() for x in parts))
            if not verify(path,info):
                raise ValueError(path.name)
            for x in parts:
                x.unlink()
            print("verified",path.relative_to(CACHE),flush=True)


if __name__=="__main__":
    main()
