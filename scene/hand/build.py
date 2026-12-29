# Makes the two arms, fine and light, unwraps them alike and binds the light one to its bones.
import os, json
import bpy, numpy as np, bmesh, time
from mathutils import Vector
S=os.environ.get('HAND_WORK','plates/hand/'); T=time.time()
J={k:np.array(v) for k,v in json.load(open('scene/hand/joints.json')).items()}; wrist=J['wrist'][0]; arm=J['arm'][0]; ax=(arm-wrist)/np.linalg.norm(arm-wrist)
src=bpy.data.objects['GEO-body_male_realistic']; sc=bpy.data.scenes.new('t'); bpy.context.window.scene=sc; sc.collection.objects.link(src)
def cut(lv):
    m=src.modifiers[0]; m.levels=m.render_levels=m.sculpt_levels=lv; bpy.context.view_layer.update()
    me=bpy.data.meshes.new_from_object(src.evaluated_get(bpy.context.evaluated_depsgraph_get())); me.transform(src.matrix_world)
    o=bpy.data.objects.new(f'arm{lv}',me); sc.collection.objects.link(o); keep=set(np.load(S+f'keep{lv}.npy').tolist())
    b=bmesh.new(); b.from_mesh(me); b.verts.ensure_lookup_table(); w=Vector(wrist); a=Vector(ax)
    bmesh.ops.delete(b,geom=[v for v in b.verts if v.index not in keep or (v.co-w).dot(a)>.105],context='VERTS'); b.to_mesh(me); b.free()
    for p in me.polygons: p.use_smooth=True
    print('lv',lv,len(me.vertices),[u.name for u in me.uv_layers],round(time.time()-T,1)); return o
hi=cut(3); lo=cut(2); sc.collection.objects.unlink(src)
# the arm's part of the body's picture plane, filling the square; both alike
L=lo.data.uv_layers.active.data; uv=np.array([l.uv[:] for l in L]); mn=uv.min(0); s=.985/(uv.max(0)-mn).max(); print('uv',mn,uv.max(0))
np.save(S+'uvraw.npy',uv)
for o in (lo,hi):
    d=o.data.uv_layers.active.data; a=np.empty(len(d)*2,'f'); d.foreach_get('uv',a); a=(a.reshape(-1,2)-mn)*s+.0075; d.foreach_set('uv',a.ravel().astype('f'))
# bones
ad=bpy.data.armatures.new('rig'); rig=bpy.data.objects.new('rig',ad); sc.collection.objects.link(rig); bpy.context.view_layer.objects.active=rig; bpy.ops.object.mode_set(mode='EDIT')
def bone(n,a,b): e=ad.edit_bones.new(n); e.head=a; e.tail=b; return e
bone('arm',wrist+ax*.12,wrist+ax*.006)
for f in('index','middle','ring','pinky'):
    p=J[f]; w=wrist*.62+p[0]*.0+(wrist+(p[0]-J['middle'][0])*.45)*.38; bone(f+'M',w,p[0])
    for i in range(3): bone(f'{f}{i}',p[i],p[i+1])
for i in range(3): bone(f'thumb{i}',J['thumb'][i],J['thumb'][i+1])
bpy.ops.object.mode_set(mode='OBJECT')
for o in sc.objects: o.select_set(o in(lo,rig))
bpy.context.view_layer.objects.active=rig; bpy.ops.object.parent_set(type='ARMATURE_AUTO')
names=[g.name for g in lo.vertex_groups]; W=np.zeros((len(lo.data.vertices),len(names)))
for v in lo.data.vertices:
    for g in v.groups: W[v.index,g.group]=g.weight
print('weights',names,'none:',int((W.sum(1)<.01).sum()),round(time.time()-T,1))
me=lo.data; me.calc_loop_triangles()
tri=np.array([t.loops[:] for t in me.loop_triangles],'i'); lv=np.array([l.vertex_index for l in me.loops],'i'); u=np.empty(len(me.loops)*2,'f'); me.uv_layers.active.data.foreach_get('uv',u)
np.savez(S+'lo.npz',co=np.array([v.co[:] for v in me.vertices]),no=np.array([v.normal[:] for v in me.vertices]),W=W,names=names,tri=tri,lv=lv,uv=u.reshape(-1,2))
hm=hi.data; hq=np.array([p.vertices[:] for p in hm.polygons if len(p.vertices)==4],'i')
np.savez(S+'hi.npz',co=np.array([v.co[:] for v in hm.vertices]),no=np.array([v.normal[:] for v in hm.vertices]),q=hq)
for m in list(lo.modifiers): lo.modifiers.remove(m)
bpy.data.objects.remove(rig)
bpy.context.preferences.filepaths.use_relative_paths=False
bpy.data.libraries.write(S+'arm.blend',{lo,hi,sc}); print('done',round(time.time()-T,1))
