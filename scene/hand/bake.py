# Bakes the fine one onto the light one: normal, cavity or light (Cycles).
import os, json
import bpy,sys,numpy as np,time
S=os.environ.get('HAND_WORK','plates/hand/'); kind=sys.argv[-1]; N=2048; T=time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
with bpy.data.libraries.load(S+'arm.blend') as (a,b): b.objects=[o for o in a.objects if o.startswith('arm')]
sc=bpy.context.scene
for o in b.objects: sc.collection.objects.link(o)
hi=bpy.data.objects['arm3']; lo=bpy.data.objects['arm2']
for o in(hi,lo):
    d=o.data.uv_layers.active.data; a=np.empty(len(d)*2,'f'); d.foreach_get('uv',a); a=a.reshape(-1,2)
    far=a[:,0]>.7; k=1.83; a[far]=(a[far]-[.742,0])*k+[.53,.895]; a[~far]*=k; d.foreach_set('uv',a.ravel()); print(o.name,a.min(0),a.max(0))
sc.render.engine='CYCLES'; c=sc.cycles; c.device='CPU'; c.use_denoising=False; sc.render.threads_mode='FIXED'; sc.render.threads=4; sc.render.bake.margin=20
im=bpy.data.images.new('b',N,N,float_buffer=True,alpha=False); im.colorspace_settings.name='Non-Color'
mt=bpy.data.materials.new('m'); mt.use_nodes=True; nt=mt.node_tree; P=nt.nodes.get('Principled BSDF'); t=nt.nodes.new('ShaderNodeTexImage'); t.image=im; nt.nodes.active=t
for o in(hi,lo): o.data.materials.clear(); o.data.materials.append(mt)
sc.world=bpy.data.worlds.new('w'); sc.world.use_nodes=True; bg=next(n for n in sc.world.node_tree.nodes if n.type=='BACKGROUND'); bg.inputs[0].default_value=(1,1,1,1); bg.inputs[1].default_value=1
def go(target,**k):
    for o in(hi,lo): o.select_set(False); o.hide_render=False
    if k.get('use_selected_to_active'): hi.select_set(True)
    else: (lo if target is hi else hi).hide_render=True
    target.select_set(True); bpy.context.view_layer.objects.active=target; bpy.ops.object.bake(use_clear=True,margin=20,**k)
if kind=='normal': c.samples=8; go(lo,type='NORMAL',use_selected_to_active=True,cage_extrusion=.0015,max_ray_distance=.004)
if kind=='light': c.samples=96; c.max_bounces=6; c.diffuse_bounces=6; P.inputs['Base Color'].default_value=(.58,.33,.24,1); P.inputs['Roughness'].default_value=1; go(hi,type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'})
if kind=='cavity':
    c.samples=16; g=nt.nodes.new('ShaderNodeNewGeometry'); e=nt.nodes.new('ShaderNodeEmission'); nt.links.new(g.outputs['Pointiness'],e.inputs[0]); nt.links.new(e.outputs[0],next(n for n in nt.nodes if n.type=='OUTPUT_MATERIAL').inputs[0]); go(hi,type='EMIT')
a=np.empty(N*N*4,'f'); im.pixels.foreach_get(a); np.save(S+f'bake_{kind}.npy',a.reshape(N,N,4)[::-1,:,:3].copy()); print(kind,'done',round(time.time()-T,1))
