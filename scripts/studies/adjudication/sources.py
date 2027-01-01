"""Only the two hash-pinned MATH archives. Python 3.11+."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
from pathlib import Path
import time
from urllib.request import urlopen, Request

REV = 'a9f8f73bcd6948a57ed922cba4e48062ef95f553'
BASE = f'https://huggingface.co/datasets/ScalingIntelligence/monkey_business/resolve/{REV}/'
SOURCES = {
    '70B': ('MATH_Llama-3-70B-Instruct.json', 655992402, '372ef3ac8921ad11daf38214c44f275acada7e76101c80893bc27dc78f132347'),
    '8B': ('MATH_Llama-3-8B-Instruct.json', 686824939, 'e2ebc4e3ff3fa3ae2c58274f839b63447aafca157c70482352a6ae279bad04b3'),
}


def require(value, message):
    if not value:
        raise ValueError(message)


def verified(path, size, expected):
    with path.open('rb') as f:
        require(path.stat().st_size == size and hashlib.file_digest(f, 'sha256').hexdigest() == expected,
                'Wrong file digest for '+path.name)


def fetch(folder, sources=SOURCES):
    folder.mkdir(parents=True, exist_ok=True)
    for name, size, expected in sources.values():
        path = folder/name
        if path.exists():
            verified(path, size, expected)
            continue
        part = folder/(name+'.part')
        step = 8*1024*1024
        offset = part.stat().st_size if part.exists() else 0
        require(offset <= size, 'Oversized partial archive')

        def block(lo):
            hi = min(lo + step, size) - 1
            req = Request(BASE+name, headers={'Range': f'bytes={lo}-{hi}'})
            for attempt in range(6):
                try:
                    with urlopen(req, timeout=45) as response:
                        require(response.status == 206 and response.headers.get('Content-Range') ==
                                f'bytes {lo}-{hi}/{size}', 'Unexpected byte range')
                        raw = response.read(hi-lo+2)
                        if len(raw) != hi-lo+1:
                            raise OSError('Incomplete transfer')
                        return raw
                except (OSError, http.client.HTTPException):
                    if attempt == 5:
                        raise
                    time.sleep(2**attempt)

        with ThreadPoolExecutor(4) as pool, part.open('ab') as out:
            for start in range(offset,size,8*step):
                for data in pool.map(block,range(start,min(start+8*step,size),step)):
                    out.write(data)
                print(name, out.tell(), flush=True)
        verified(part, size, expected)
        part.rename(path)
        print(name, 'verified', flush=True)
