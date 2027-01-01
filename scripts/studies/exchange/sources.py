from pathlib import Path
import hashlib
import time
import urllib.request

REV = 'a9f8f73bcd6948a57ed922cba4e48062ef95f553'
BASE = f'https://huggingface.co/datasets/ScalingIntelligence/monkey_business/resolve/{REV}/'
SOURCES = {
    '70B': ('GSM8K_Llama-3-70B-Instruct.json', 333467388, '22ff8a363d5a5b8ea5a6c299285d8f615ec32b9c1fe08e8253cc1a6c9c7c323f'),
    '8B': ('GSM8K_Llama-3-8B-Instruct.json', 367281014, '0e334c7010a2eb39ab0aaf38cdd196da0b6219a95fd69f82d35b8f51e46ed765'),
}
MATH = ('https://raw.githubusercontent.com/openai/grade-school-math/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/data/test.jsonl',
        '3730d312f6e3440559ace48831e51066acaca737f6eabec99bccb9e4b3c39d14')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def fetch(folder):
    folder.mkdir(exist_ok=True, parents=True)
    gs = folder/'test.jsonl'
    if not gs.exists():
        with urllib.request.urlopen(MATH[0], timeout=30) as f:
            gs.write_bytes(f.read(2000000))
    require(hashlib.sha256(gs.read_bytes()).hexdigest() == MATH[1], 'GSM8K source mismatch')
    for name, size, sha in SOURCES.values():
        p = folder/name
        if not p.exists():
            tmp = p.with_suffix('.partial')
            for retry in range(5):
                start = tmp.stat().st_size if tmp.exists() else 0
                if start == size:
                    break
                require(start < size, 'unexpected partial size')
                req = urllib.request.Request(BASE+name, headers={'Range':f'bytes={start}-{size-1}'})
                try:
                    with urllib.request.urlopen(req, timeout=60) as r:
                        require((r.status == 200 and not start) or
                                (r.status == 206 and r.headers.get('Content-Range') == f'bytes {start}-{size-1}/{size}'),
                                'unexpected range')
                        with tmp.open('ab') as f:
                            while chunk := r.read(1024*1024):
                                require(f.tell()+len(chunk) <= size, 'unexpected file size')
                                f.write(chunk)
                except OSError:
                    if retry == 4:
                        raise
                    time.sleep(2**retry)
            require(tmp.stat().st_size == size, 'incomplete archive')
            with tmp.open('rb') as f:
                require(hashlib.file_digest(f,'sha256').hexdigest() == sha, 'corrupt download')
            tmp.rename(p)
        with p.open('rb') as f:
            require(p.stat().st_size == size and hashlib.file_digest(f,'sha256').hexdigest() == sha, 'archive mismatch')
        print(name, 'verified', flush=True)
