"""Optional spot checks of format and example indexing using full archive columns."""
from collections import defaultdict
from hashlib import sha256
import pyarrow.parquet as pq
import requests
from fetch import ROOT
from panel import read, NAMES, META

REV="c38a4ee89ee74ad149f3bd9b4978a719b40abe2b"
SAMPLES = [
    (0,0,"google_flan_t5_xl","162d30eaf27e3b37771ca01a0f0f576904e963f0d2b6d5fcc1c780cb60f0a8ed"),
    (0,0,"meta_llama_llama_3_8b","d03903e0e8a88b6e47fe0c8a63d3708af0846374f0a3d79e980b5c722eaee713"),
    (243,76,"mistralai_mistral_7b_v0_1","9968959b63675fbf04ae700de2a10e7e1aa8fbb0b0f92012f05c631c2be716a7"),
    (243,76,"tiiuae_falcon_40b","41e3b8e2fbe8682543eba406598215381f3b8b89a18307a88d7e124e32c7ca43"),
    (97,30,"google_gemma_7b","f43cb462f9c5c7a21234e6ffbe62dea4dea8d8c27d9c77806776086fe0b76d55"),
    (97,30,"ibm_mistralai_merlinite_7b","f45d1c64eeb5bf17d42c5d0f1a283bcd81a1e30a2192aeebfdd680866fdcd3b5"),
]


def audit():
    matrix = read()
    ROOT.mkdir(parents=True,exist_ok=True)
    for f,k,m,pin in SAMPLES:
        p=ROOT/f"format_{f}_{m}.parquet"
        if not p.exists():
            url=(f"https://huggingface.co/datasets/PromptEval/PromptEval_MMLU_full/resolve/{REV}/"
                 f"format_{f}/{m}-00000-of-00001.parquet")
            r=requests.get(url,timeout=90)
            r.raise_for_status()
            assert sha256(r.content).hexdigest()==pin
            p.write_bytes(r.content)
        assert sha256(p.read_bytes()).hexdigest()==pin
        table=pq.read_table(p,columns=["subject","example","correctness"])
        group=defaultdict(dict)
        for x in table.to_pylist():
            group[x["subject"]][x["example"]]=x["correctness"]
        for s,n in META["subjects"].items():
            assert set(group[s])==set(range(n)), (f,s)
            bits=sum(v<<j for j,v in group[s].items())
            assert bits==matrix[s][NAMES.index(m)][k], (f,s,m,k)
        print("Checked",f,k,m,table.num_rows)


if __name__=="__main__":
    audit()
