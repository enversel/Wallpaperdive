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
  # Even if the model hallucinates outside original alpha, it cannot own that pixel.
  layer[0,2]=[120,40,200,255] if tag=="topwear" else [0,0,0,0]
  Image.fromarray(layer).save(gen/(tag+".png"))
  Image.fromarray(depth).save(gen/(tag+"_depth.png"))
 result=worker.project_masks(p/"source.png",gen,out)
 labels=np.asarray(Image.open(out/"ownership.png"))
 parts={r["id"]:i+1 for i,r in enumerate(result["parts"])}
 assert result["width"]==4 and result["height"]==8
 assert labels[0,0]==0 and labels[2,0]==parts["st_topwear"] and labels[3,3]==parts["st_objects"]
 assert result["overlapPixels"]==8
 assert np.all(labels[7,:]==0)
 print("See-through inverse square padding, alpha clipping, depth overlap and residual preservation PASS")
