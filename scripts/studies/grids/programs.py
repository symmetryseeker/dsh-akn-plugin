"""A fixed, task-independent grammar of bounded grid operations on tuples of digit strings."""
from collections import Counter
from functools import lru_cache
from itertools import groupby

COLORS = "0123456789"
SYMMETRY = ("id","lr","ud","cw","ccw","half","transpose","anti")
LOGIC = ("union","intersection","xor","neither","left-only","right-only")
OBJECTS = ("largest","smallest","most-colors","least-colors","densest")


def build():
    # Static order starts with common geometric, compression and object priors.
    out = ["id","crop","lr","ud","transpose","cw","ccw","half","anti",
           "compress","largest","remove-lines","smallest","fill-holes","invert",
           "mode-pixel","rare-pixel","non-bg-count","count-colors","up2","up3",
           "tile2","tile3","mirror-x","mirror-y","mirror-both","kronecker",
           "gravity-down","gravity-up","gravity-left","gravity-right"]
    out.extend(OBJECTS[2:])
    out.extend(["crop-rare","crop-secondary","row-sort","col-sort","majority",
                "crop-border","box","solid-box","rays","line-row","line-col",
                "top","bottom","left","right","four-corners","outline"])
    for tag in ("hole","paint","replace-bg","mask-rare"):
        out += [tag+"-"+c for c in COLORS]
    for axis in "hv":
        for op in LOGIC:
            out += ["split-"+axis+"-"+op+"-"+c for c in COLORS]
    for a in ("crop","compress","remove-lines","largest","smallest"):
        for b in SYMMETRY[1:]+("up2","up3","tile2","mirror-both","invert","compress"):
            if a!=b:
                out.append(a+"|"+b)
    assert len(set(out))==len(out)
    return tuple(out)


PROGRAMS = build()


def trans(g):
    return tuple(map("".join,zip(*g)))


def lr(g):
    return tuple(x[::-1] for x in g)


def bounds(points):
    ys,xs = zip(*points)
    return min(ys),min(xs),max(ys)+1,max(xs)+1


def crop(g,points):
    if not points:
        return None
    y,x,u,v = bounds(points)
    return tuple(row[x:v] for row in g[y:u])


def area(points):
    y,x,u,v = bounds(points)
    return (u-y)*(v-x)


@lru_cache(maxsize=128)
def palette(g):
    counts = Counter("".join(g))
    order = sorted(counts,key=lambda c:(-counts[c],c))
    bg = order[0]
    rare = min(order,key=lambda c:(counts[c],c))
    return bg,rare,tuple(order)


@lru_cache(maxsize=128)
def points(g):
    bg = palette(g)[0]
    return frozenset((i,j) for i,row in enumerate(g) for j,c in enumerate(row) if c!=bg)


def components(cells):
    seen = set()
    for pos in sorted(cells):
        if pos in seen:
            continue
        group = {pos}
        stack = [pos]
        while stack:
            y,x = stack.pop()
            for q in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
                if q in cells and q not in group:
                    group.add(q)
                    stack.append(q)
        seen.update(group)
        yield group


@lru_cache(maxsize=64)
def objects(g):
    return list(components(points(g)))


@lru_cache(maxsize=64)
def holes(g):
    h,w = len(g),len(g[0])
    bg = palette(g)[0]
    blanks = {(i,j) for i,row in enumerate(g) for j,c in enumerate(row) if c==bg}
    return frozenset(cell for group in components(blanks)
                     if not any(y in (0,h-1) or x in (0,w-1) for y,x in group)
                     for cell in group)


def paint(g,cells,value):
    out = list(map(list,g))
    for y,x in cells:
        out[y][x] = value
    return tuple(map("".join,out))


@lru_cache(maxsize=128)
def halves(g,axis):
    if axis=="v":
        g = trans(g)
    size = len(g)//2
    if not size:
        return None
    a,b = g[:size],g[-size:]
    if axis=="v":
        a,b = trans(a),trans(b)
    return a,b


@lru_cache(maxsize=1024)
def masks(g,axis,op):
    parts = halves(g,axis)
    if parts is None:
        return None
    a,b = parts
    # A common background across both panels; ignore an odd middle separator.
    bg = palette(a+b)[0]
    cases = {"union":{1,2,3},"intersection":{3},"xor":{1,2},"neither":{0},
             "left-only":{2},"right-only":{1}}[op]
    template = tuple("".join("X" if 2*(x!=bg)+(y!=bg) in cases else bg
                             for x,y in zip(u,v)) for u,v in zip(a,b))
    return template


def compress(g):
    return tuple(row for row,_ in groupby(g))


@lru_cache(maxsize=4096)
def primitive(g,p):
    if p=="id": return g
    if p=="lr": return lr(g)
    if p=="ud": return g[::-1]
    if p=="transpose": return trans(g)
    if p=="cw": return trans(g[::-1])
    if p=="ccw": return trans(g)[::-1]
    if p=="half": return lr(g[::-1])
    if p=="anti": return lr(trans(g)[::-1])
    if p.startswith("split-"):
        t = masks(g,p[6],p[8:-2])
        return None if t is None else tuple(r.replace("X",p[-1]) for r in t)
    h,w = len(g),len(g[0])
    bg,rare,order = palette(g)
    ink = order[1] if len(order)>1 else bg
    if p=="crop": return crop(g,points(g))
    if p=="compress": return trans(compress(trans(compress(g))))
    if p=="remove-lines":
        rows = [row for row in g if len(set(row))>1]
        keep = [j for j,row in enumerate(trans(g)) if len(set(row))>1]
        return tuple("".join(r[j] for j in keep) for r in rows) if rows and keep else None
    if p in OBJECTS:
        def key(group):
            if p=="largest": return len(group)
            if p=="smallest": return -len(group)
            if p=="densest": return len(group)/area(group)
            n = len({g[y][x] for y,x in group})
            return n if p=="most-colors" else -n
        groups = objects(g)
        return crop(g,max(groups,key=key)) if groups else None
    if p in ("crop-rare","crop-secondary"):
        target = rare if p=="crop-rare" else ink
        return crop(g,[(i,j) for i,row in enumerate(g) for j,c in enumerate(row) if c==target])
    if p=="crop-border":
        return tuple(s[1:-1] for s in g[1:-1]) if min(w,h)>2 else None
    if p=="invert":
        return tuple(s.translate(str.maketrans(bg+ink,ink+bg)) for s in g) if len(order)==2 else None
    if p=="mode-pixel": return (bg,)
    if p=="rare-pixel": return (rare,)
    if p=="non-bg-count":
        n = len(points(g))
        return (ink*n,) if 1<=n<=30 else None
    if p=="count-colors": return (ink*len(order),)
    if p.startswith("up"):
        n = int(p[-1])
        return tuple("".join(x*n for x in s) for s in g for _ in range(n))
    if p.startswith("tile"):
        n = int(p[-1])
        return tuple(s*n for s in g)*n
    if p=="mirror-x": return tuple(s+s[::-1] for s in g)
    if p=="mirror-y": return g+g[::-1]
    if p=="mirror-both": return tuple(s+s[::-1] for s in (g+g[::-1]))
    if p=="kronecker":
        if max(h,w)>6: return None
        return tuple("".join(line if x!=bg else bg*w for x in s) for s in g for line in g)
    if p.startswith("gravity-"):
        base = trans(g) if p in ("gravity-up","gravity-down") else g
        out = []
        for row in base:
            data = row.replace(bg,"")
            pad = bg*(len(row)-len(data))
            out.append(data+pad if p in ("gravity-left","gravity-up") else pad+data)
        return trans(out) if p in ("gravity-up","gravity-down") else tuple(out)
    if p=="row-sort": return tuple("".join(sorted(s)) for s in g)
    if p=="col-sort": return trans(primitive(trans(g),"row-sort"))
    if p=="majority": return (bg*w,)*h
    if p in ("top","bottom","left","right"):
        if p in ("top","bottom"): return (g[0 if p=="top" else -1],)
        return tuple(s[0 if p=="left" else -1] for s in g)
    if p=="four-corners": return (g[0][0]+g[0][-1],g[-1][0]+g[-1][-1])
    if p in ("box","solid-box","outline"):
        if not points(g): return None
        a,b,u,v = bounds(points(g))
        if p=="outline":
            return paint(g,[(y,x) for y in range(a+1,u-1) for x in range(b+1,v-1)],bg)
        return paint(g,[(y,x) for y in range(a,u) for x in range(b,v)
                        if p=="solid-box" or y in (a,u-1) or x in (b,v-1)],ink)
    if p in ("rays","line-row","line-col"):
        ys = {y for y,x in points(g)} if p!="line-col" else set()
        xs = {x for y,x in points(g)} if p!="line-row" else set()
        return paint(g,[(y,x) for y in range(h) for x in range(w) if y in ys or x in xs],ink)
    if p=="fill-holes" or p.startswith("hole-"):
        return paint(g,holes(g),ink if p=="fill-holes" else p[-1])
    if p.startswith("paint-"): return paint(g,points(g),p[-1])
    if p.startswith("replace-bg-"): return tuple(s.replace(bg,p[-1]) for s in g)
    if p.startswith("mask-rare-"): return tuple(s.replace(rare,p[-1]) for s in g)
    raise ValueError(p)


def run(g,program,size=30):
    for p in program.split("|"):
        g = primitive(g,p)
        if g is None or not (1<=len(g)<=size and 1<=len(g[0])<=size):
            return None
    return g
