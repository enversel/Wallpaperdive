"""Pure geometry test; no GPU, source download, or provider required."""
import importlib.util
from pathlib import Path
import tempfile
import numpy as np
from PIL import Image

root=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location("see",root/"scripts/segmentation-runtime/see-through-worker.py")
worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
with tempfile.TemporaryDirectory() as directory:
 p=Path(directory); out=p/"out"; gen=p/"gen"; gen.mkdir()
 w,h=4,8
 original=np.zeros((h,w,4),dtype=np.uint8)
 original[:,:,:3]=[120,40,200]
 original[:,:,3]=255
 original[0,0,3]=0
 Image.fromarray(original).save(p/"source.png")
 for tag,_ in worker.TAGS:
  # Upstream output is centered in square x=2..5, with a hidden overlap.
  layer=np.zeros((8,8,4),dtype=np.uint8)
  depth=np.full((8,8),255,dtype=np.uint8)
  if tag=="topwear":
   layer[1:7,2:6]=[120,40,200,255];depth[1:7,2:6]=160
  elif tag=="objects":
   layer[3:5,2:6]=[120,40,200,255];depth[3:5,2:6]=25
  elif tag=="back hair":
   # Only exists beneath the topwear, never owns a source pixel.
   layer[2:3,2:6]=[20,30,40,255];depth[2:3,2:6]=230
  # Even if the model hallucinates outside original alpha, it cannot own that pixel.
  layer[0,2]=[120,40,200,255] if tag=="topwear" else [0,0,0,0]
  Image.fromarray(layer).save(gen/(tag+".png"))
  Image.fromarray(depth).save(gen/(tag+"_depth.png"))
 result=worker.project_masks(p/"source.png",gen,out)
 labels=np.asarray(Image.open(out/"ownership.png"))
 parts={r["id"]:i+1 for i,r in enumerate(result["parts"])}
 assert result["width"]==4 and result["height"]==8
 assert labels[0,0]==0 and labels[2,0]==parts["st_topwear"] and labels[3,3]==parts["st_objects"]
 assert result["overlapPixels"]==12
 assert np.all(labels[7,:]==0)
 print("See-through inverse square padding, alpha clipping, depth overlap and residual preservation PASS")
 restored=worker.project_restored(p/"source.png",gen,p/"restored")
 assert [part["id"] for part in restored["parts"]]==["st_objects","st_topwear","st_back_hair"]
 assert "st_back_hair" not in parts
 hair=np.asarray(Image.open(p/"restored"/"st_back_hair.png"))
 assert tuple(hair[2,0])==(20,30,40,255)
 topwear=np.asarray(Image.open(p/"restored"/"st_topwear.png"))
 assert tuple(topwear[0,0])==(120,40,200,255) and original[0,0,3]==0
 assert np.asarray(Image.open(p/"restored"/"st_back_hair_depth.png"))[2,0]==230
 print("STR full restored RGBA retains wholly occluded and outside-source candidates in native coordinates PASS")

# Exercise the real adapter without pretending a mocked GPU ran. The upstream
# cache calls its encoder once per batch and stores the exact original tags.
from types import SimpleNamespace
class FakeTensor:
 def __init__(self,values,device="cuda"):
  self.values=values; self.device=device
 def cpu(self):
  return FakeTensor(self.values,"cpu")
calls=[]
class FakeCuda:
 def empty_cache(self): calls.append("empty_cache")
 def mem_get_info(self): return (500*1048576,12000*1048576)
 def memory_allocated(self): return 100*1048576
 def memory_reserved(self): return 200*1048576
def concat(tensors,dim=0):
 assert dim==0 and all(a.device=="cpu" for a in tensors)
 return FakeTensor([v for a in tensors for v in a.values],"cpu")
torch=SimpleNamespace(cuda=FakeCuda(),cat=concat)
class FakePipeline:
 def __init__(self): self.encoded=[]; self.unloaded=False
 def encode_cropped_prompt_77tokens(self,prompts):
  self.encoded.append(list(prompts))
  return FakeTensor(list(prompts)),FakeTensor([p+"-pool" for p in prompts])
 def cache_tag_embeds(self,unload_textencoders=True):
  a,b=self.encode_cropped_prompt_77tokens(["head","hair","tail"])
  assert a.values==["head","hair","tail"] and b.values==["head-pool","hair-pool","tail-pool"]
  assert a.device==b.device=="cpu"
  self.unloaded=unload_textencoders
worker.enable_sequential_tag_cache(FakePipeline,torch)
pipe=FakePipeline()
pipe.cache_tag_embeds()
assert pipe.encoded==[["head"],["hair"],["tail"]] and pipe.unloaded
assert "encode_cropped_prompt_77tokens" not in vars(pipe)
pipe.encode_cropped_prompt_77tokens(["new","normal"])
assert pipe.encoded[-1]==["new","normal"]
class FailingPipeline(FakePipeline):
 def encode_cropped_prompt_77tokens(self,prompts): raise RuntimeError("CUDA allocation failed")
# Independent mock class uses original cache, not a double-installed wrapper.
FailingPipeline.cache_tag_embeds=FakePipeline.cache_tag_embeds
p=FailingPipeline()
try:
 p.cache_tag_embeds()
except RuntimeError as e:
 assert str(e)=="CUDA allocation failed"
else: raise AssertionError("error must not be swallowed")
assert "encode_cropped_prompt_77tokens" not in vars(p)
print("Sequential tag cache, exact tag order, CPU staging and error restoration PASS")

# On native Windows both builders receive the same NF4, group-offload-free
# parameters; the call adapter frees only unused GPU allocator blocks.
args=worker.windows_nf4_args(Path("/models"))
assert args.quant_mode=="nf4" and not args.group_offload and not args.cpu_offload
assert args.repo_id_layerdiff.endswith("layerdiff") and args.repo_id_depth.endswith("marigold")
class MockLayerDiff:
 def __call__(self,tag):
  calls.append(tag)
  return {"tag":tag}
worker.release_between_layerdiff_passes(MockLayerDiff,torch)
p=MockLayerDiff()
assert p("body")=={"tag":"body"} and calls[-2:]==["body","empty_cache"]
assert p("head")=={"tag":"head"} and calls[-2:]==["head","empty_cache"]
print("Windows resident NF4 mode and between-pass allocator cleanup PASS")

# The BF16 path uses the same local checkpoints and group offload hooks,
# while avoiding transient fp32 allocations.
loads, moves, offloads, caches = [], [], [], []
class Component:
 def to(self, **kwargs): moves.append(kwargs)
class Loader:
 @classmethod
 def from_pretrained(cls, repo, **kwargs):
  loads.append((repo,kwargs)); return Component()
class Pipe(Component):
 @classmethod
 def from_pretrained(cls,repo,**kwargs):
  loads.append((repo,kwargs))
  return cls()
 def __init__(self):
  self.vae=self.trans_vae=self.unet=self.text_encoder=self.text_encoder_2=Component()
 def enable_group_offload(self,device,**kwargs): offloads.append((device,kwargs))
 def cache_tag_embeds(self): caches.append(True)
module=SimpleNamespace(TransparentVAE=Loader,UNetFrameConditionModel=Loader,
  KDiffusionStableDiffusionXLPipeline=Pipe,MarigoldDepthPipeline=Pipe)
args=SimpleNamespace(repo_id_layerdiff="/local/layerdiff",repo_id_depth="/local/marigold",group_offload=True)
torch_bf16=SimpleNamespace(bfloat16="bf16")
worker.build_bf16_layerdiff(module,args,torch_bf16)
worker.build_bf16_marigold(module,args,torch_bf16)
assert len(loads)==5 and all(k["torch_dtype"]=="bf16" and k["local_files_only"] and k["low_cpu_mem_usage"] for _,k in loads)
assert all(k["device"]=="cuda" and k["dtype"]=="bf16" for k in moves)
assert offloads==[("cuda",{"num_blocks_per_group":1})]*2 and caches==[True,True]
print("BF16 checkpoint dtype, offline local load, group_offload hook and cache configuration PASS")
