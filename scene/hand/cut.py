# Takes the realistic body out of the Human Base Meshes bundle, at two levels of detail.
import os, json
import bpy, numpy as np, heapq, sys
S=os.environ.get('HAND_WORK','plates/hand/')
o=bpy.data.objects['GEO-body_male_realistic']; sc=bpy.data.scenes.new('t'); bpy.context.window.scene=sc; sc.collection.objects.link(o)
out={}
for lv in (3,2):
    m=o.modifiers[0]; m.levels=m.render_levels=m.sculpt_levels=lv; bpy.context.view_layer.update()
    e=o.evaluated_get(bpy.context.evaluated_depsgraph_get()); me=e.to_mesh()
    n=len(me.vertices); co=np.empty(n*3,'f'); me.vertices.foreach_get('co',co); co=co.reshape(-1,3); M=np.array(o.matrix_world); co=co@M[:3,:3].T+M[:3,3]
    no=np.empty(n*3,'f'); me.vertices.foreach_get('normal',no); no=no.reshape(-1,3)@np.linalg.inv(M[:3,:3]); no/=np.linalg.norm(no,axis=1,keepdims=True)
    q=np.array([p.vertices[:] for p in me.polygons if len(p.vertices)==4],'i')
    ed=np.empty(len(me.edges)*2,'i'); me.edges.foreach_get('vertices',ed); ed=ed.reshape(-1,2)
    lo=co[:,0].min(); mid=(co[:,0].min()+co[:,0].max())/2
    arm=(co[:,0]<lo+.17)&(co[:,2]>.6)&(co[:,2]<1.1)
    seed=np.where(arm)[0][np.argmin(co[arm][:,2]+ (co[arm][:,0]-lo)*2)]
    print('lv',lv,n,'seed',co[seed])
    out[f'co{lv}']=co; out[f'no{lv}']=no; out[f'q{lv}']=q; out[f'ed{lv}']=ed; e.to_mesh_clear()
np.savez(S+'body.npz',**out)
