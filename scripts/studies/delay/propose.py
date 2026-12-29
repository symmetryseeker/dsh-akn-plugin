"""Sender-only forecasts. Each sender uses its own 26 initial examples."""
import sys
import json
import numpy as np
from split import ROOT, HERE, sha


def read(name,dtype,shape,expected=None):
    b = (ROOT/(name+'.bin')).read_bytes()
    assert sha(b)==(expected or json.loads((HERE/'inputs.json').read_bytes())[name])
    return np.frombuffer(b,dtype=dtype).reshape(shape).astype(np.int64)


def propose():
    x = read('history','<i2',(30,4,50,617))
    y = read('classes','u1',(30,4,50))
    message = bytearray()
    for i in range(30):
        for s in range(1,4):
            seed,q = x[i,s,:26],x[i,s,26:]
            if s==3:
                cost = -(q@seed.T)
            else:
                delta = q[:,None,:]-seed[None,:,:]
                cost = ((delta**2) if s==1 else np.abs(delta)).sum(axis=2)
            guess = y[i,s,cost.argmin(axis=1)]
            message.extend(np.stack((guess,y[i,s,26:]),axis=1).astype('u1').tobytes())
    (ROOT/'proposal.bin').write_bytes(message)
    print(len(message),sha(message))


if __name__=='__main__':
    propose()
