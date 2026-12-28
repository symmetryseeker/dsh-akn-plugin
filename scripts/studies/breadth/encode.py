"""Compute fixed representations offline. Reads no held-out class labels."""
import os
os.environ.update(HF_HUB_OFFLINE="1",TRANSFORMERS_OFFLINE="1",HF_HUB_DISABLE_PROGRESS_BARS="1",
                  TOKENIZERS_PARALLELISM="false",OMP_NUM_THREADS="4",MKL_NUM_THREADS="4")
import json
from time import perf_counter
import numpy as np
from prepare import CACHE,DATA,MODELS,REFS,verify


def neural(name):
    import torch
    from transformers import AutoTokenizer,AutoModel
    path = CACHE/name
    for f,info in REFS[name]["files"].items():
        assert verify(path/f,info)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    model = AutoModel.from_pretrained(path,local_files_only=True,trust_remote_code=False,
                                      use_safetensors=True,attn_implementation="eager").to(device).eval()
    tok = AutoTokenizer.from_pretrained(path,local_files_only=True,trust_remote_code=False)
    assert model.config.hidden_size==384
    print("encoder",name,device,flush=True)

    @torch.inference_mode()
    def encode(texts):
        order = sorted(range(len(texts)),key=lambda j:len(texts[j]))
        out = np.empty((len(texts),384),dtype=np.float32)
        for start in range(0,len(order),64):
            ix = order[start:start+64]
            prefix = "query: " if name=="e5-small-v2" else ""
            inputs = tok([prefix+texts[i] for i in ix],padding=True,truncation=True,
                         max_length=128,return_tensors="pt").to(device)
            states = model(**inputs).last_hidden_state
            if name=="bge-small-en-v1.5":
                values = states[:,0]
            else:
                weights = inputs["attention_mask"].unsqueeze(-1)
                values = (states*weights).sum(1)/weights.sum(1)
            out[ix] = torch.nn.functional.normalize(values,p=2,dim=1).cpu().numpy()
        assert np.isfinite(out).all() and np.allclose(np.linalg.norm(out,axis=1),1,atol=.0001)
        return out
    return encode


def main():
    from sklearn.feature_extraction.text import TfidfVectorizer
    from scipy.sparse import save_npz
    for i in (3,0,1,2):
        model = MODELS[i]
        pending = [(code,CACHE/code/(model+(".npz" if i==3 else ".npy"))) for code in DATA]
        pending = [(k,f) for k,f in pending if not f.exists()]
        if not pending:
            continue
        encoder = neural(model) if i!=3 else None
        for code,path in pending:
            start = perf_counter()
            data = json.loads((CACHE/code/"visible.json").read_bytes())
            texts = data["train"]+data["tests"]
            tmp = path.with_name("new"+path.suffix)
            if i==3:
                tool = TfidfVectorizer(sublinear_tf=True,ngram_range=(1,2),smooth_idf=True,norm="l2")
                tool.fit(data["train"])
                mat = tool.transform(texts)
                save_npz(tmp,mat)
            else:
                np.save(tmp,encoder(texts),allow_pickle=False)
            tmp.replace(path)
            print(code,model,len(texts),round(perf_counter()-start,2),flush=True)
        del encoder


if __name__=="__main__":
    main()
