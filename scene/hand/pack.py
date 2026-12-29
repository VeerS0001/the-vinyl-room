# Turns the hand the way the site holds it, fits the grip to the record and writes hand.bin and rig.js.
import os, json
import numpy as np, json, os
from scipy.ndimage import gaussian_filter, label, distance_transform_edt, binary_dilation
from scipy.optimize import least_squares
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw
S=os.environ.get('HAND_WORK','plates/hand/'); OUT='public/hand/'; os.makedirs(OUT,exist_ok=True)
J={k:np.array(v) for k,v in json.load(open('scene/hand/joints.json')).items()}; d=np.load(S+'lo.npz'); co,no,W,names,tri,lv,uv=[d[k] for k in('co','no','W','names','tri','lv','uv')]
far=uv[:,0]>.7; uv=uv.copy(); uv[far]=(uv[far]-[.742,0])*1.83+[.53,.895]; uv[~far]*=1.83
unit=lambda v:v/np.linalg.norm(v)
F=['index','middle','ring','pinky']; DIR=dict(index=-.10,middle=-.02,ring=.05,pinky=.13); SCALE=10.0
# the palm, as the site holds it: fingers to -z, the back of the hand to +y
wrist=J['wrist'][0]; knuck=np.mean([J['index'][0],J['middle'][0],J['ring'][0],J['pinky'][0]],0)
z=unit(wrist-J['middle'][0]); x=J['pinky'][0]-J['index'][0]; x=unit(x-(x@z)*z); y=np.cross(z,x); Rp=np.c_[x,y,z]; print('back of the hand faces',y.round(2))
pc=lambda p:SCALE*(p-wrist)@Rp
Kn={f:pc(J[f][0]) for f in F}; Ln={f:SCALE*np.linalg.norm(np.diff(J[f],axis=0),axis=1) for f in F+['thumb']}
OLD=dict(index=([-.3,.02,-.02],-.09,[.45,.28,.21]),middle=([-.09,.05,-.07],-.02,[.5,.33,.22]),ring=([.12,.03,-.03],.05,[.46,.31,.21]),pinky=([.31,-.02,.08],.14,[.36,.21,.18]))
TH=np.array([[-.24,-.08,.74],[-.5,-.13,.38],[-.62,-.15,.08],[-.66,-.15,-.15]])
want=np.mean([OLD[f][0][2]-sum(OLD[f][2]) for f in('index','middle')]); shift=np.array([-.09-Kn['middle'][0],.095-Kn['middle'][1],want+np.mean([Ln[f].sum()-Kn[f][2] for f in('index','middle')])]); print('shift',shift.round(3))
for f in F: Kn[f]=Kn[f]+shift
print({f:Kn[f].round(3).tolist() for f in F},{f:Ln[f].round(3).tolist() for f in Ln})
C=lambda p:pc(p)+shift
def turn(a,b): # the smallest turn that takes a to b
    v=np.cross(a,b); c=a@b; K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return np.eye(3)+K+K@K/(1+c)
bones=[]; inv=[]
def add(n,parent,head,R,p): # R: how this part is turned in the sculpture, from straight. p: where it starts there
    bones.append(dict(name=n,parent=parent,head=[round(float(v),5) for v in head])); M=np.eye(4); M[:3,:3]=R.T; M[:3,3]=-R.T@p; inv.append(M)
add('palm',-1,C(wrist),np.eye(3),C(wrist))
ad=unit(C(J['arm'][0])-C(wrist)); add('arm',0,C(wrist),turn(np.array([0,0,1.]),ad),C(wrist))
tail={}
for f in F+['thumb']:
    pts=np.array([C(p) for p in J[f]]); head=pts[0].copy(); par=0; R=np.eye(3)
    for i in range(3):
        dr=unit(TH[i+1]-TH[i]) if f=='thumb' else np.array([np.sin(DIR[f]),0,-np.cos(DIR[f])])
        s=unit(pts[i+1]-pts[i]); now=R@dr; R=turn(now,s)@R; add(f'{f}{i}',par,head,R,pts[i]); par=len(bones)-1; head=head+dr*np.linalg.norm(pts[i+1]-pts[i])
    tail[f]=head
# --- poses: every fingertip where it was before
rx=lambda a:np.array([[1,0,0],[0,np.cos(a),-np.sin(a)],[0,np.sin(a),np.cos(a)]]); ry=lambda a:np.array([[np.cos(a),0,np.sin(a)],[0,1,0],[-np.sin(a),0,np.cos(a)]]); rz=lambda a:np.array([[np.cos(a),-np.sin(a),0],[np.sin(a),np.cos(a),0],[0,0,1]])
def fk(p,rots):
    at=p[0].copy(); R=np.eye(3)
    for i in range(3): R=R@rots[i]; at=at+R@(p[i+1]-p[i])
    return at
def oldpts(f):
    if f=='thumb': return TH
    a,dr,l=OLD[f]; p=[np.array(a)]; [p.append(p[-1]+k*np.array([np.sin(dr),0,-np.cos(dr)])) for k in l]; return np.array(p)
H={b['name']:np.array(b['head']) for b in bones}; newpts=lambda f:np.array([H[f+'0'],H[f+'1'],H[f+'2'],tail[f]])
P=dict(open=dict(index=[.06,.2,.14],middle=[.12,.26,.18],ring=[.18,.32,.2],pinky=[.22,.34,.22],thumb=[[-.05,-.12,.05],[-.12,-.08,0],[-.1,-.12,0]]),
 pinch=dict(index=[.19,.3,.09],middle=[.18,.28,.08],ring=[.18,.3,.09],pinky=[.26,.3,.1],thumb=[[-.32,-.54,.14],[-.05,.13,0],[.06,.09,0]]),
 point=dict(index=[.1,.16,.12],middle=[.62,.98,.6],ring=[.76,1.06,.64],pinky=[.8,1.02,.62],thumb=[[-.24,-.4,.1],[-.16,-.24,0],[-.24,-.3,0]]),
 tap=dict(index=[.44,.42,.24],middle=[.5,.72,.42],ring=[.62,.86,.5],pinky=[.68,.86,.5],thumb=[[-.2,-.32,.1],[-.12,-.18,0],[-.18,-.22,0]]),
 knob=dict(index=[.36,.46,.3],middle=[.38,.46,.28],ring=[.5,.56,.34],pinky=[.62,.62,.4],thumb=[[-.36,-.5,.14],[-.02,-.02,0],[.02,-.1,0]]),
 hold=dict(index=[.34,.5,.26],middle=[.5,.66,.4],ring=[.64,.8,.5],pinky=[.7,.84,.52],thumb=[[-.4,-.52,.14],[-.06,.02,0],[.04,0,0]]))
out={k:{f:np.array(v).round(3).tolist() for f,v in pose.items()} for k,pose in P.items()}
# --- geometry
index=[b['name'] for b in bones]; WW=np.zeros((len(co),len(bones)))
for i,n in enumerate(names): WW[:,index.index('palm' if n.endswith('M') else str(n))]+=W[:,i]
key=np.round(np.c_[lv,uv*1e5]).astype(np.int64); _,first,back=np.unique(key,axis=0,return_index=True,return_inverse=True); back=back.ravel()
vi=lv[first]; pos=C(co[vi]); nor=no[vi]@Rp; U=uv[first]; idx=back[tri]; w=WW[vi]; top=np.argsort(-w,axis=1)[:,:4]; ww=np.take_along_axis(w,top,1); ww/=ww.sum(1,keepdims=True); wq=np.round(ww*255).astype(int); wq[:,0]+=255-wq.sum(1)
print('verts',len(vi),'tris',len(idx),'size',pos.min(0).round(2),pos.max(0).round(2))
lo,hi=pos.min(0),pos.max(0); pq=np.round((pos-lo)/(hi-lo)*65535).astype('<u2'); nq=np.round(nor*32767).astype('<i2'); uq=np.round(U.clip(0,1)*65535).astype('<u2')
arr=[('position',pq),('normal',nq),('uv',uq),('joint',top.astype('u1')),('weight',wq.astype('u1')),('index',idx.astype('<u2'))]
head=dict(count=len(vi),tris=len(idx),min=lo.round(5).tolist(),max=hi.round(5).tolist(),bones=[dict(b,inverse=[round(float(v),6) for v in m.T.ravel()]) for b,m in zip(bones,inv)],tips={f:tail[f].round(5).tolist() for f in tail})
hb=json.dumps(head,separators=(',',':')).encode(); hb+=b' '*(-(len(hb)+4)%4)
open(OUT+'hand.bin','wb').write(len(hb).to_bytes(4,'little')+hb+b''.join(a.tobytes()+b'\0'*(-a.nbytes%4) for _,a in arr)); print('hand.bin',os.path.getsize(OUT+'hand.bin'))
# --- where every texel is on the hand
N=2048; A=np.c_[pos,nor,w@np.eye(w.shape[1])]; M=np.zeros((N,N,A.shape[1]),'f'); on=np.zeros((N,N),bool)
for t in idx:
    p=U[t]*N; x0,y0=np.floor(p.min(0)-1).astype(int).clip(0,N-1); x1,y1=np.ceil(p.max(0)+1).astype(int).clip(0,N-1); X,Y=np.meshgrid(np.arange(x0,x1+1)+.5,np.arange(y0,y1+1)+.5)
    D=(p[1]-p[0])[0]*(p[2]-p[0])[1]-(p[2]-p[0])[0]*(p[1]-p[0])[1]
    if abs(D)<1e-9: continue
    b=((X-p[0,0])*(p[2]-p[0])[1]-(p[2]-p[0])[0]*(Y-p[0,1]))/D; c=((p[1]-p[0])[0]*(Y-p[0,1])-(X-p[0,0])*(p[1]-p[0])[1])/D; a=1-b-c; k=(a>-.02)&(b>-.02)&(c>-.02); r=N-1-np.arange(y0,y1+1)
    yy,xx=np.where(k); M[r[yy],x0+xx]=a[k][:,None]*A[t[0]]+b[k][:,None]*A[t[1]]+c[k][:,None]*A[t[2]]; on[r[yy],x0+xx]=True
near=distance_transform_edt(~on,return_distances=False,return_indices=True); fill=lambda a:a[near[0],near[1]]
np.savez(S+'maps.npz',M=M,on=on); print('texels',on.mean().round(3)); np.savez(S+'rig.npz',index=np.array(index),pts=np.array([[C(p) for p in J[f]] for f in F+['thumb']]))

arm=index.index('arm'); a=(np.c_[pos,np.ones(len(pos))]@inv[arm].T)[:,:3]; far=ww.max(1)*(top[:,0]==arm)>.97
for z0 in (.1,.2,.3,.4,.6,.8): k=far&(abs(a[:,2]-z0)<.04); print('arm at',z0,'half width',np.abs(a[k,0]).max().round(3),'half depth',np.abs(a[k,1]).max().round(3)) if k.any() else None
js=dict(bones=[dict(name=b['name'],parent=b['parent'],head=b['head'],inverse=[round(float(v),5) for v in m.T.ravel()]) for b,m in zip(bones,inv)],tips={f:tail[f].round(5).tolist() for f in tail},poses=out)
open(OUT+'rig.js','w').write('// Made with the sculpted hand (see scene/hand): its bones, where each sits in the sculpture, and what each pose turns them to.\nexport default '+json.dumps(js,separators=(',',':'))+';\n'); print('rig.js',os.path.getsize(OUT+'rig.js'))

# --- the grip: the pads of the fingers on the vinyl and the thumb under its edge, measured on the skin itself
def euler(p_,y_,r_): return ry(y_)@rx(p_)@rz(r_)
up=euler(-.1,.3,0).T@np.array([0,1.,0]); out_=euler(-.1,.3,0).T@np.array([np.sin(.16),0,np.cos(.16)]); level=-.508/1.12; edge=euler(-.1,.3,0).T@(np.array([0,-.5,.057])/1.12)@out_
IM=[m for m in inv]
def skinned(f,rots,sub):
    R=np.eye(3); at=H[f+'0'].copy(); T=[(np.eye(4),0)]; res=ww_sub[sub][:,[0]]*0; acc=np.zeros((len(sub),3)); hom=np.c_[pos[sub],np.ones(len(sub))]
    acc+=WS[sub][:,[0]]*pos[sub]
    a_=index.index('arm'); q=(hom@IM[a_].T)[:,:3]+H['arm']; acc+=WS[sub][:,[a_]]*q; tot=WS[sub][:,0]+WS[sub][:,a_]
    p=newpts(f)
    for i in range(3):
        if i: at=at+R@(p[i]-p[i-1])
        R=R@rots[i]; j=index.index(f'{f}{i}'); q=(hom@IM[j].T)[:,:3]@R.T+at; acc+=WS[sub][:,[j]]*q; tot=tot+WS[sub][:,j]
    return acc/np.maximum(tot,1e-6)[:,None]
WS=np.zeros((len(pos),len(bones))); np.put_along_axis(WS,top,ww,1); ww_sub=ww
rng=np.random.default_rng(1)
for f in F+['thumb']:
    th=f=='thumb'; js_=[index.index(f'{f}{i}') for i in range(3)]; sub=np.where(WS[:,js_[2]]>.5)[0]; sub=rng.choice(sub,min(500,len(sub)),replace=False); a0=np.array(P['pinch'][f],float).ravel()
    rot=(lambda a:[rx(a[3*i])@ry(a[3*i+1])@rz(a[3*i+2]) for i in range(3)]) if th else (lambda a:[rx(-v) for v in a])
    free=np.array([1,1,1,1,1,0,1,1,0],bool) if th else np.ones(3,bool)
    was=fk(oldpts(f),rot(a0)); goalout=min(was@out_,edge-.10) if not th else edge-.13
    def full(v): a=a0.copy(); a[free]=v; return a
    def cost(v):
        a=full(v); s_=skinned(f,rot(a),sub); h_=s_@up; tip=fk(newpts(f),rot(a))
        gap=(np.partition(h_,6)[6]-(level+.0085)) if not th else (np.partition(h_,-6)[-6]-(level-.0085))
        side=(tip@np.cross(up,out_)-was@np.cross(up,out_)) if th else 0
        extra=[] if th else [(a[2]-.55*a[1])*.5, max(0,-a[0]+.02)*3]
        return np.r_[gap*40,(tip@out_-goalout)*(6 if th else 1.5),side*2,(a-a0)[free]*(.3 if th else .25),extra]
    r=least_squares(cost,a0[free]); a=full(r.x); c=cost(r.x); out['pinch'][f]=(a.reshape(3,3) if th else a).round(3).tolist(); print('grip',f,'gap',(c[0]/40).round(4),'inside',(edge-fk(newpts(f),rot(a))@out_).round(3),out['pinch'][f])
# the arm narrows into its sleeve
js['poses']=out; open(OUT+'rig.js','w').write('// Made with the sculpted hand (see scene/hand): its bones, where each sits in the sculpture, and what each pose turns them to.\nexport default '+json.dumps(js,separators=(',',':'))+';\n')
