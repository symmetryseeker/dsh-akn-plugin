"""Static comparisons of archived Python patches. Never import or run candidate code."""
import ast
import re
import warnings
from pathlib import Path
from functools import lru_cache

def allowed(path):
    parts=path.split('/')
    return (all(re.fullmatch(r'[a-zA-Z0-9_.-]+',x) and x not in ('.','..') for x in parts)
            and not set(parts[:-1]).intersection({'test','tests','testing','docs','examples','migrations'})
            and parts[-1].endswith('.py') and not parts[-1].startswith('test_')
            and not parts[-1].endswith('_test.py'))

HUNK=re.compile(r'^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@')
def edits(patch):
    """Identify edits by their old-side anchor. Zero-length hunks start after the given line."""
    lines=(patch or '').splitlines()
    path=None
    results=[]
    i=0
    while i<len(lines):
        if lines[i].startswith('diff --git '):path=None
        if (lines[i].startswith('--- ') and i+2<len(lines) and lines[i+1].startswith('+++ ')
                and HUNK.match(lines[i+2])):
            old=lines[i][4:].split('\t')[0]
            path=old[2:] if old.startswith('a/') and allowed(old[2:]) else None
            i+=2
            continue
        h=HUNK.match(lines[i])
        i+=1
        if not h or not path:continue
        a,count,b,new=h.groups()
        rem=int(count or 1)
        produced=int(new or 1)
        pos=int(a)-int(rem>0)
        if pos<0:return []
        pending=[]
        current=None
        while (rem or produced) and i<len(lines):
            line=lines[i]
            if line.startswith('\\ No newline at end of file'):
                i+=1
                continue
            if line.startswith(' '):
                if current is not None:pending.append(current);current=None
                rem-=1
                produced-=1
                pos+=1
            elif line.startswith(('-','+')):
                if current is None:current=[path,pos,0,[]]
                if line.startswith('-'):
                    current[2]+=1
                    pos+=1
                    rem-=1
                else:
                    current[3].append(line[1:].rstrip())
                    produced-=1
            else:break
            if rem<0 or produced<0:return []
            i+=1
        if rem or produced:return []
        if current is not None:pending.append(current)
        results.extend((p,x,d,tuple(y)) for p,x,d,y in pending)
    return results

@lru_cache(maxsize=64)
def functions(file):
    code=Path(file).read_bytes()
    if not code:return None
    try:
        with warnings.catch_warnings():
            warnings.simplefilter('ignore',SyntaxWarning)
            tree=ast.parse(code)
    except (SyntaxError,ValueError,UnicodeError,RecursionError):return None
    items=[]
    def visit(node,prefix):
        if isinstance(node,(ast.ClassDef,ast.FunctionDef,ast.AsyncFunctionDef)):
            prefix=prefix+(node.name,)
            if not isinstance(node,ast.ClassDef):
                start=min([node.lineno]+[x.lineno for x in node.decorator_list])
                items.append((start,node.end_lineno,prefix))
        for child in ast.iter_child_nodes(node):visit(child,prefix)
    visit(tree,())
    return len(code.splitlines()),items

def signatures(changes,lookup):
    paths,funcs,lines,exact=set(),set(),set(),set()
    known=True
    for p,x,d,added in changes:
        paths.add(p)
        lines.add((p,x,d))
        exact.add((p,x,d,added))
        mapping=functions(lookup(p))
        if not mapping or x+d>mapping[0]:
            known=False
            continue
        n,items=mapping
        point=min(x+1,n)
        enclosing=[name for lo,hi,name in items if lo<=point<=hi]
        funcs.add((p,max(enclosing,key=len,default=())))
    return [paths,funcs if known else set(),lines,exact]

def anonymize(all_signatures):
    """Use within-task equivalence-class IDs. Zero denotes unknown evidence."""
    ids=[{} for _ in range(4)]
    return [[m.setdefault(frozenset(value),len(m)+1) if value else 0
             for value,m in zip(sig,ids)] for sig in all_signatures]
