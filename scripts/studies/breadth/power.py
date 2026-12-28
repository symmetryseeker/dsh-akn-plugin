"""Planning illustration only. No observed treatment results or API prices are inputs."""
from math import ceil
from statistics import NormalDist


def scenario(win,loss,m=10,rho=.1,power=.8,alpha=.05/4):
    # Binary task success. The switch charge applies to outcome changes here.
    # Private -> shared changes yield +.99 or -1.51 before the fixed charge.
    assert 0<=win<=1 and 0<=loss<=1-win and 0<=rho<1 and m>0
    delta=.99*win-1.51*loss
    variance=.99**2*win+1.51**2*loss-delta**2
    mu=delta-.001
    assert mu>0
    z=NormalDist().inv_cdf(1-alpha/2)+NormalDist().inv_cdf(power)
    design_effect=1+(m-1)*rho
    clusters=ceil(z*z*variance*design_effect/(m*mu**2))
    return round(mu*1000,2),clusters,clusters*m


if __name__=="__main__":
    for w,l in ((.08,.04),(.12,.05),(.15,.05)):
        print(w,l,scenario(w,l))
