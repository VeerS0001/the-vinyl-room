# Keeps the right hand and forearm.
import os, json
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra, connected_components
S=os.environ.get('HAND_WORK','plates/hand/')
d=np.load(S+'body.npz')
for lv in (3,2):
    co,no,q,ed=[d[f'{k}{lv}'] for k in('co','no','q','ed')]; n=len(co)
    w=np.linalg.norm(co[ed[:,0]]-co[ed[:,1]],axis=1)
    G=coo_matrix((w,(ed[:,0],ed[:,1])),shape=(n,n)).tocsr()
    nc,lab=connected_components(G,directed=False); print('parts',nc)
    lo=co[:,0].min(); near=np.where((co[:,0]<lo+.12)&(co[:,2]>.7))[0]
    print('x-min vert',co[np.argmin(co[:,0])])
    seed=np.argmin(co[:,0]) # somewhere on the hand or arm
    g=dijkstra(G,directed=False,indices=seed,limit=.42)
    r=np.isfinite(g); print('region',r.sum(),co[r].min(0),co[r].max(0))
    if lv==3: np.savez(S+'arm3.npz',co=co[r],no=no[r],idx=np.where(r)[0])
    keep=np.where(r)[0]; m=-np.ones(n,int); m[keep]=np.arange(len(keep)); qq=m[q]; qq=qq[(qq>=0).all(1)]
    np.save(S+f'keep{lv}.npy',keep); np.savez(S+f'arm{lv}.npz',co=co[keep],no=no[keep],q=qq)
