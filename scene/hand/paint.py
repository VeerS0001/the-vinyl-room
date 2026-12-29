# Paints the skin over the baked relief and light: colour, relief and roughness.
import os, json
import numpy as np, json, sys
from scipy.ndimage import gaussian_filter as G, label, distance_transform_edt, binary_dilation, binary_fill_holes, map_coordinates, zoom
from scipy.spatial import cKDTree
from PIL import Image
S=os.environ.get('HAND_WORK','plates/hand/'); OUT='public/hand/'; N=2048; rng=np.random.default_rng(7)
d=np.load(S+'maps.npz'); M,on=d['M'],d['on']; from scipy.ndimage import binary_erosion; on=binary_erosion(on,iterations=3); r=np.load(S+'rig.npz'); pts=r['pts']; ks=np.where(on.ravel())[0]; A=M.reshape(-1,M.shape[2])[ks]; P=A[:,:3].astype(float); Nn=A[:,3:6].astype(float); Nn/=np.linalg.norm(Nn,axis=1,keepdims=True)+1e-9; W=A[:,6:]
cav=np.load(S+'bake_cavity.npy')[:,:,0]; nb=np.load(S+'bake_normal.npy'); L=np.load(S+'bake_light.npy'); L=np.stack([zoom(L[:,:,i],N/L.shape[0],order=1) for i in range(3)],2) if L.shape[0]!=N else L
put=lambda v,bg=0:(lambda o:(o.__setitem__(ks,v),o.reshape(N,N))[1])(np.full(N*N,bg,float)); lin=lambda h:np.array([((int(h[i:i+2],16)/255+.055)/1.055)**2.4 for i in(1,3,5)])
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def noise(freq,seed):
    g=np.random.default_rng(seed).random((48,48,48)); q=(P*freq+100)%47; return map_coordinates(g,q.T,order=1,mode='grid-wrap')
def net(size,seed,stretch=(1,1,1)): # skin's own fine lines: the edges between small cells
    k=np.array(stretch)/size; lo=P.min(0)*k-1; hi=P.max(0)*k+1; pick=np.floor(P*k).astype(int); cells=np.unique(pick,axis=0); allc=np.unique(np.concatenate([cells+np.array(o) for o in np.ndindex(3,3,3)])-1,axis=0)
    c=allc+np.random.default_rng(seed).random(allc.shape); f,_=cKDTree(c).query(P*k,k=2,workers=4); return np.clip(f[:,1]-f[:,0],0,.5)*2
dorsal=ss(-.15,.45,Nn[:,1]); family=np.stack([W[:,2+3*i:5+3*i].sum(1) for i in range(5)],1); finger=family.max(1); who=family.argmax(1)
red=np.zeros(len(P)); wr=np.zeros(len(P)); tipness=np.zeros(len(P))
warp=noise(9,1)-.5; warp2=noise(23,2)-.5
for i in range(5):
    p=pts[i]; own=np.clip(family[:,i]*1.6,0,1)
    for j in range(3):
        ax=p[j+1]-p[j]; ax/=np.linalg.norm(ax); q=P-p[j]; t=q@ax; far=np.linalg.norm(q,axis=1); k=[.13,.085,.06][j]*(1.15 if i==4 else 1)
        red+=dorsal*np.exp(-(far/(k*1.9))**2)*[.55,.85,.6][j]
        if j: # the folds over a joint: a few deep ones, a little uneven, more towards its middle
            side=np.linalg.norm(q-np.outer(t,ax),axis=1); f=np.cos((t+warp*.045+warp2*.02)*2*np.pi/(.034 if j==1 else .028)); wr+=own*dorsal*np.exp(-(t/(k*.85))**2)*np.clip(f*-1-.1,0,1)*(1 if j==1 else .7)
    e=p[3]-p[2]; l=np.linalg.norm(e); tipness+=own*ss(.35,1.0,(P-p[2])@e/l/l)
blot=noise(3.2,3)*.5+noise(8,4)*.3+noise(19,5)*.2; mott=noise(42,6); 
# veins across the back of the hand
vein=np.full(len(P),9.); z0=.62
for path in ([[.05,.60],[.10,.42],[.19,.24],[.20,.06]],[[.10,.42],[.02,.26],[.01,.08]],[[.05,.60],[-.08,.44],[-.17,.26],[-.21,.08]],[[.02,.9],[.05,.60]],[[-.17,.26],[-.10,.14]]):
    for a,b in zip(path,path[1:]):
        a,b=np.array(a),np.array(b); q=np.c_[P[:,0]+(noise(5,8)-.5)*.10,P[:,2]+(noise(5,9)-.5)*.10]-a; t=np.clip(q@(b-a)/((b-a)@(b-a)),0,1); vein=np.minimum(vein,np.linalg.norm(q-np.outer(t,b-a),axis=1))
vein=np.exp(-(vein/.030)**2)*ss(.35,.8,Nn[:,1])*(1-ss(.2,.7,finger))
# nails, out to the crease that runs round each
cb=G(np.where(on&(cav>.2),cav,.505),1.1); nail=np.zeros((N,N)); along=np.zeros((N,N)); pos=np.zeros((N,N,3)); pos[on]=P
for i,(cx,cy) in {0:(33,116),1:(131,30),2:(244,31),3:(343,90),4:(30,248)}.items():
    cx,cy=cx*N/700,cy*N/700
    for again in range(3): # the ring that runs round it: the deepest place along each spoke
        th=np.linspace(0,2*np.pi,96,endpoint=False); R0=np.arange(17,[41,44,44,38,52][i],.5); v=map_coordinates(cb,[cy+np.outer(np.sin(th),R0),cx+np.outer(np.cos(th),R0)],order=1); pre=v+.0011*abs(R0-[28,31,31,26,37][i]); rr=R0[pre.argmin(1)]
        for _ in range(4): md=np.median(np.stack([np.roll(rr,k) for k in range(-6,7)]),0); rr=np.where(abs(rr-md)>5,md,rr)
        rr=np.convolve(np.r_[rr[-3:],rr,rr[:3]],np.ones(7)/7,'valid'); cx+=(rr*np.cos(th)).mean(); cy+=(rr*np.sin(th)).mean()
    cx,cy=int(cx),int(cy); y0,x0=max(0,cy-90),max(0,cx-90); yy,xx=np.mgrid[y0:cy+90,x0:cx+90]; ang=np.arctan2(yy-cy,xx-cx)%(2*np.pi); m=np.hypot(yy-cy,xx-cx)<np.interp(ang,np.r_[th,2*np.pi],np.r_[rr,rr[0]])-1; print('nail',i,'reach',rr.min().round(1),rr.max().round(1),'area',int(m.sum()))
    e=pts[i][3]-pts[i][2]; e/=np.linalg.norm(e); t=(pos[y0:cy+90,x0:cx+90]-pts[i][2])@e; a,b=np.percentile(t[m],[2,98]); s=np.clip(G(m.astype(float),1.6)*1.25-.12,0,1); nail[y0:cy+90,x0:cx+90]=np.maximum(nail[y0:cy+90,x0:cx+90],s); along[y0:cy+90,x0:cx+90]=np.where(s>0,(t-a)/(b-a),along[y0:cy+90,x0:cx+90])
nl,al=nail.ravel()[ks],along.ravel()[ks]
crease=np.clip((.497-cav.ravel()[ks])*9,0,1)
fine=net(.030,11,(1,1,.66)); finer=net(.016,12); lines=(1-fine)**2*.65+(1-finer)**2*.35
# colour
C=lambda h:lin(h)[None]; mix=lambda a,b,t:a+(b-a)*np.clip(t,0,1)[:,None]
col=np.repeat(C('#9c6a4b'),len(P),0); col=mix(col,C('#b57f62'),(1-dorsal)*.85); col=mix(col,C('#9a4f3b'),red*.42*(.7+.6*blot)); col=mix(col,C('#b0604a'),tipness*.42*(1.15-dorsal*.4)); col=mix(col,C('#6e6156'),vein*.2)
col*=(.84+.32*blot)[:,None]*np.array([[1,1,1]]); col[:,0]*=1+.05*(blot-.5); col*=(.95+.10*mott)[:,None]; col*=(1-.13*lines*(.4+.6*dorsal))[:,None]
col=mix(col,col*C('#c9826c')*1.0,crease*.75); col=mix(col,col*C('#c08a76'),wr*.55)
plate=np.repeat(C('#bd8370'),len(P),0); plate=mix(plate,C('#cfa594'),ss(.30,.16,al)*.7); plate=mix(plate,C('#d8c3ae'),ss(.86,.93,al)*.85); plate*=(.96+.08*mott)[:,None]
col=mix(col,plate,nl); col*=np.clip(L.reshape(-1,3)[ks],.35,1)
# height, in the hand's own units, then its slope
h=-(lines*.0017*(.35+.65*dorsal)+wr*(.0025+.0045*noise(14,21)))*(1-nl)+vein*.0035+nl*.0005*np.cos(P[:,0]*300)
H=put(h); near=distance_transform_edt(~on,return_distances=False,return_indices=True); H=H[near[0],near[1]]; texel=np.median(np.linalg.norm(np.diff(pos,axis=1),axis=2)[on[:,1:]&on[:,:-1]]); print('texel',texel.round(5))
gx=np.gradient(H,axis=1)/texel; gy=-np.gradient(H,axis=0)/texel; n=nb*2-1; sx=n[:,:,0]/np.maximum(n[:,:,2],.3)*1.5-gx; sy=n[:,:,1]/np.maximum(n[:,:,2],.3)*1.5-gy; sx*=on[near[0],near[1]]; k=1/np.sqrt(1+sx*sx+sy*sy); nm=np.stack([sx*k,sy*k,k],2)*.5+.5; print('slope pct',np.percentile(np.abs(sx[on]),[50,90,99]).round(3))
rough=.50+.10*(blot-.5)+.13*lines+.06*red-.05*tipness*(1-dorsal)+crease*.15; rough=rough*(1-nl)+(.24+.05*mott)*nl
sr=lambda a:np.where(a<=.0031308,a*12.92,1.055*np.maximum(a,1e-9)**(1/2.4)-.055)
full=lambda v:np.stack([put(v[:,i])[near[0],near[1]] for i in range(3)],2); im=lambda a:Image.fromarray((np.clip(a,0,1)*255+.5).astype('uint8'))
cm=im(sr(full(col))); nmI=im(nm); rg=im(put(rough)[near[0],near[1]])
cm.save(OUT+'skin.webp',quality=84,method=6); nmI.save(OUT+'relief.webp',quality=88,method=6); rg.resize((1024,1024),Image.LANCZOS).save(OUT+'rough.webp',quality=80,method=6)
for n_,i_ in(('skin',cm),('relief',nmI)): i_.resize((1024,1024),Image.LANCZOS).save(OUT+n_+'-small.webp',quality=86,method=6)
