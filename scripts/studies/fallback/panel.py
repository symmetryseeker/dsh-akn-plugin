"""Study 89. Rebuild counts without labels, then join original candidate grades separately."""
import argparse
from collections import Counter
import json
from pathlib import Path
import sys

HERE=Path(__file__).resolve().parent
PREV=HERE.parent/'adjudication'
sys.path.insert(0,str(PREV))
from sources import SOURCES,fetch,verified,require
from build import sha,key,table
from vote_replay import archive

GEMMA={'7B':('MATH_Gemma-7B.json',696003538,'a302091f22ce9faf99dcd191d6f441901931116d3adf8c1ac377ac926bb62c46')}
HEADER='cohort,item,proposer,local,private,cross,strong'
MODELS=('70B','8B','7B')


def extract(root,model,grades):
    name,size,digest=(GEMMA if model=='7B' else SOURCES)[model]
    file=root/name
    verified(file,size,digest)
    result={}
    for row in archive(file):
        i=row['orig_dset_idx']
        require(type(i) is int and i>=0 and i not in result and row['orig_dset_split']=='test','bad identity')
        require(len(row['samples'])==len(row['is_corrects'])==10000,'bad count')
        prefix='AEN89' if model=='7B' else 'AEN88'
        indices=sorted(range(10000),key=lambda j:sha(f'{prefix}/{i}/{model}/{j}'))
        marks=None
        if grades and model!='70B':
            require(all(type(v) is bool for v in row['is_corrects']),'bad candidate grades')
            marks=[row['is_corrects'][j] for j in indices]
        result[i]=((sha(row['question']),sha(row['prompt']),sha(row['gt_answer'])),
                   [key(row['samples'][j]) for j in indices],marks)
    print('Verified',model,len(result),flush=True)
    return result


def group(rows,grades):
    roster=json.loads((PREV/'roster.json').read_bytes())['retained']
    require(len(set(roster))==len(roster)==128 and all(set(rows[m])==set(roster) for m in MODELS),'roster mismatch')
    counts,linked=Counter(),Counter()
    for i in roster:
        a,b,c=(rows[m][i] for m in MODELS)
        require(a[0]==b[0]==c[0],f'question, prompt or reference mismatch {i}')

        def record(cohort,model,source,offset,other,private=None,strong=None):
            ballot=source[1][offset:offset+4]
            valid=[v for v in ballot if v]
            candidate=max(valid,key=valid.count) if valid else ''
            matches=lambda sample:-1 if sample is None else (sample.count(candidate) if candidate else 0)
            cell=(cohort,i,model,matches(ballot),matches(private),matches(other),matches(strong))
            counts[cell]+=1
            if grades:
                grade=int(source[2][offset+ballot.index(candidate)]) if candidate else -1
                linked[(*cell,grade)]+=1

        for j in range(1250):
            if not any(a[1][8*j:8*j+4]):
                record('prior','8B',b,4*j,c[1][4*j:4*j+4],strong=a[1][8*j+4:8*j+8])
        for j in range(625):
            start=5000+8*j
            x,y=b[1][start+4:start+8],c[1][start+4:start+8]
            record('balanced','8B',b,start,y,private=x)
            record('balanced','7B',c,start,x,private=y)
    require(sum(n for k,n in counts.items() if k[0]=='balanced')==160000,'balanced coverage')
    require(sum(n for k,n in counts.items() if k[0]=='prior')==1830,'historical coverage')
    if grades:
        history=Counter()
        for k,n in linked.items():
            if k[0]=='prior':
                history[k[-1]]+=n
        require(history==Counter({-1:228,1:285,0:1317}),'historical endpoint changed')
    return counts,linked


def save(file,content,check):
    path=HERE/file
    if check:
        require(path.read_text(encoding='utf8')==content,'changed '+file)
    else:
        path.write_text(content,encoding='utf8',newline='\n')


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('llama',type=Path)
    ap.add_argument('gemma',type=Path)
    ap.add_argument('--fetch',action='store_true')
    ap.add_argument('--check',action='store_true')
    ap.add_argument('--grades',action='store_true')
    args=ap.parse_args()
    if args.fetch:
        fetch(args.llama)
        fetch(args.gemma,GEMMA)
    if args.grades:
        require((HERE/'policy.csv').exists(),'freeze policy before scoring')
    rows={m:extract(args.gemma if m=='7B' else args.llama,m,args.grades) for m in MODELS}
    counts,linked=group(rows,args.grades)
    save('counts.csv',table(HEADER+',count',counts),args.check or args.grades)
    if args.grades:
        save('grades.csv',table(HEADER+',grade,count',linked),args.check)
    print('Matched all prompts, references and items.',len(counts),'unlabelled strata')


if __name__=='__main__':
    main()
