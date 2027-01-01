"""Build anonymous MATH signatures, then (only with --grades) link archived marks."""
import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import re
import sys
from urllib.request import urlopen

from sources import SOURCES, fetch, verified

HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from vote_replay import archive,require

OLD='https://raw.githubusercontent.com/openai/grade-school-math/3101c7d5072418e28b9008a6636bde82a006892c/grade_school_math/data/test.jsonl'
OLD_DIGEST='3730d312f6e3440559ace48831e51066acaca737f6eabec99bccb9e4b3c39d14'
# Match the upstream Minerva final-answer capture. No symbolic evaluation during voting.
FINAL=re.compile(r'Final Answer: The final answer is(.*?). I hope it is correct.')
ALPHABET='0123456789ABC'


def key(sample):
    m=FINAL.search(sample+'I hope it is correct.')
    return m[1].strip() if m else ''


def normalized(q):
    return ''.join(c for c in q.lower() if c.isalnum())


def sha(s):
    return sha256(s.encode()).digest()


def previous(folder,download):
    path=folder/'test.jsonl'
    if download and not path.exists():
        with urlopen(OLD,timeout=45) as f:
            path.write_bytes(f.read(2000000))
    raw=path.read_bytes()
    require(sha256(raw).hexdigest()==OLD_DIGEST,'GSM8K mismatch')
    used=json.loads((HERE.parent/'exchange'/'roster.json').read_bytes())['retained']
    questions=raw.splitlines()
    return {normalized(json.loads(questions[i])['question']) for i in used}


def extract(folder,model,grades):
    name,size,expected=SOURCES[model]
    file=folder/name
    verified(file,size,expected)
    data={}
    for obj in archive(file):
        i=obj['orig_dset_idx']
        require(type(i) is int and i>=0 and i not in data and obj['orig_dset_split']=='test','bad item')
        require(len(obj['samples'])==len(obj['is_corrects'])==10000,'coverage')
        order=sorted(range(10000),key=lambda j:sha(f'AEN88/{i}/{model}/{j}'))
        if model=='8B':
            order=order[:5000]
        marks=None
        if grades:
            require(all(type(x) is bool for x in obj['is_corrects']),'nonboolean archive mark')
            marks=[obj['is_corrects'][j] for j in order]
        data[i]=(obj['question'],sha(obj['prompt']),sha(obj['gt_answer']),
                 [key(obj['samples'][j]) for j in order],marks)
    print('Source verified',model,len(data),flush=True)
    return data


def panel(strong,peer,old,grades):
    info={'available':[len(strong),len(peer)],'only70B':sorted(strong.keys()-peer.keys()),
          'only8B':sorted(peer.keys()-strong.keys()),'mismatch':[],'prior':[],'duplicate':[],'retained':[]}
    patterns,labels=Counter(),Counter()
    seen=set()
    for i in sorted(strong.keys() & peer.keys()):
        a,b=strong[i],peer[i]
        if a[:2]!=b[:2]:
            info['mismatch'].append(i)
            continue
        require(a[2]==b[2],'different reference answer')
        question=normalized(a[0])
        if question in old or question in seen:
            info['prior' if question in old else 'duplicate'].append(i)
            continue
        seen.add(question)
        info['retained'].append(i)
        for j in range(1250):
            def positions(k):
                return a[k][8*j:8*j+4]+b[k][4*j:4*j+4]+a[k][8*j+4:8*j+8]
            codes={}
            sig=''.join(codes.setdefault(v,ALPHABET[len(codes)+1]) if v else '0' for v in positions(3))
            patterns[i,sig]+=1
            if grades:
                mask=sum(int(flag)<<slot for slot,flag in enumerate(positions(4)))
                labels[i,sig,mask]+=1
    require(info['retained'],'no matched questions')
    return info,patterns,labels


def table(header,counts):
    return header+'\n'+''.join(','.join(map(str,(*row,n)))+'\n' for row,n in sorted(counts.items()))


def artifact(file,s,check):
    path=HERE/file
    if check:
        require(path.read_text(encoding='utf8')==s,'changed '+file)
    else:
        path.write_text(s,encoding='utf8',newline='\n')


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('folder',type=Path)
    ap.add_argument('--fetch',action='store_true')
    ap.add_argument('--grades',action='store_true')
    ap.add_argument('--check',action='store_true')
    args=ap.parse_args()
    if args.fetch:
        fetch(args.folder)
    if args.grades:
        require((HERE/'choices.csv').exists(),'freeze decisions before grades')
    old=previous(args.folder,args.fetch)
    items=[extract(args.folder,m,args.grades) for m in ('70B','8B')]
    info,patterns,labels=panel(*items,old,args.grades)
    artifact('roster.json',json.dumps(info,indent=2)+'\n',args.grades or args.check)
    artifact('patterns.csv',table('item,pattern,count',patterns),args.grades or args.check)
    if args.grades:
        artifact('grades.csv',table('item,pattern,mask,count',labels),args.check)
    print('Matched',len(info['retained']),'questions',sum(patterns.values()),'blocks')
    print({k:v for k,v in info.items() if k!='retained'})


if __name__=='__main__':
    main()
