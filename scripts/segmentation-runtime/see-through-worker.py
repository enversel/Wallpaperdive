"""Wallpaperdive adapter for pinned See-through V3, Apache-2.0 upstream.
Preserve native-coordinate restored RGBA and relative depth for STR.
The legacy ownership-only path remains available for earlier callers.
"""
import argparse
import gc
import importlib.util
import json
import os
from pathlib import Path
import sys

# Ordered categories are the V3 body/head tags, excluding the composite head.
TAGS = [
    ("front hair", "front_hair"), ("back hair", "back_hair"),
    ("headwear", "accessory"), ("face", "face"), ("irides", "eye"),
    ("eyebrow", "brow"), ("eyewhite", "eye"), ("eyelash", "eye"),
    ("eyewear", "accessory"), ("ears", "accessory"), ("earwear", "accessory"),
    ("nose", "face"), ("mouth", "mouth"), ("neck", "neck"),
    ("neckwear", "accessory"), ("topwear", "cloth"), ("handwear", "hand"),
    ("bottomwear", "skirt"), ("legwear", "leg"), ("footwear", "foot"),
    ("tail", "tail"), ("wings", "accessory"), ("objects", "accessory"),
]

def project_masks(source, generated, output):
    """Undo upstream square padding and restore exact source coordinates.
    Every label is from an actual predicted alpha mask. Depth is relative
    (lower=nearer), ties favor RGB/alpha agreement. Unmatched source is residual.
    """
    import numpy as np
    from PIL import Image

    src = np.asarray(Image.open(source).convert("RGBA"))
    h, w = src.shape[:2]
    if w < 2 or h < 2 or w * h > 12_000_000 or max(w,h)>4096 or max(w/h,h/w)>4:
        raise ValueError("Source size outside limits")
    side = max(w, h)
    px, py = (side - w) // 2, (side - h) // 2
    eligibility = src[..., 3] > 0
    owners = np.zeros((h, w), dtype=np.uint8)
    closest = np.full((h, w), np.inf, dtype=np.float32)
    depth_map = np.full((h, w), 255, dtype=np.uint8)
    hit_count = np.zeros((h, w), dtype=np.uint8)
    original_rgb = src[..., :3].astype(np.int16)

    def source_space(file, mode, resample):
        with Image.open(file) as im:
            if im.width != im.height or not 1 <= im.width <= 2048:
                raise ValueError("Unexpected See-through square output")
            return np.asarray(im.convert(mode).resize((side, side), resample).crop((px, py, px+w, py+h)))

    for n, (tag, _) in enumerate(TAGS, 1):
        layer_file, depth_file = generated / (tag + ".png"), generated / (tag + "_depth.png")
        # A missing alpha/depth pair is a broken pipeline, not an absent semantic part.
        if not layer_file.is_file() or not depth_file.is_file():
            raise ValueError("Expected alpha/depth pair missing: " + tag)
        layer = source_space(layer_file, "RGBA", Image.Resampling.BILINEAR)
        depth = source_space(depth_file, "L", Image.Resampling.NEAREST)
        mask = (layer[..., 3] >= 16) & eligibility
        hit_count += mask
        # Use model depth substantially more than color. Color agreement is a
        # secondary cue because generated RGB can differ from the illustration.
        rgb_error = np.abs(layer[..., :3].astype(np.int16) - original_rgb).mean(axis=2, dtype=np.float32)
        score = depth.astype(np.float32) + rgb_error * 0.35 + (255-layer[..., 3]).astype(np.float32)*0.18
        take = mask & (score < closest)
        closest[take] = score[take]
        owners[take] = n
        depth_map[take] = depth[take]
    # Remove zero-assignment tags (entirely hidden or absent), compact labels.
    parts = []
    translation = np.zeros(len(TAGS)+1, dtype=np.uint8)
    for n, (tag, role) in enumerate(TAGS, 1):
        yy, xx = np.nonzero(owners == n)
        if not xx.size:
            continue
        translation[n] = len(parts)+1
        parts.append({"id":"st_"+tag.replace(" ","_"),"name":tag,"role":role,
            "box":[int(xx.min()),int(yy.min()),int(xx.max())+1,int(yy.max())+1],
            "pixels":int(xx.size),"depth":float(np.median(depth_map[yy,xx]))/255})
    if not parts:
        raise ValueError("No original pixels assigned")
    owners = translation[owners]
    output.mkdir(parents=True, exist_ok=True)
    Image.fromarray(owners, "L").save(output/"ownership.png")
    # Alpha encodes assigned pixels so unassigned background is distinguishable.
    depth_rgba = np.stack((depth_map, depth_map, depth_map, (owners>0).astype(np.uint8)*255), axis=2)
    Image.fromarray(depth_rgba, "RGBA").save(output/"depth.png")
    return {"width":w,"height":h,"parts":parts,"overlapPixels":int(np.sum(hit_count>1)),
        "unassignedPixels":int(np.sum(eligibility & (owners==0))),"ownerFile":"ownership.png","depthFile":"depth.png"}

def project_restored(source, generated, output):
    """Return full restored layer art, including wholly occluded pixels.
    Inverse only upstream square padding; never reslice by source alpha or
    another layer. Each layer carries its own original-coordinate depth map.
    """
    import numpy as np
    from PIL import Image

    with Image.open(source) as src:
        w, h = src.size
    if w < 2 or h < 2 or w*h > 12_000_000 or max(w,h)>4096 or max(w/h,h/w)>4:
        raise ValueError("Source size outside limits")
    side=max(w,h)
    px,py=(side-w)//2,(side-h)//2
    def source_space(file,mode,resample):
        with Image.open(file) as im:
            if im.width!=im.height or not 1<=im.width<=2048:
                raise ValueError("Unexpected See-through square output")
            return im.convert(mode).resize((side,side),resample).crop((px,py,px+w,py+h))
    output.mkdir(parents=True,exist_ok=True)
    parts=[]
    for tag,role in TAGS:
        layer_file,depth_file=generated/(tag+".png"),generated/(tag+"_depth.png")
        if not layer_file.is_file() or not depth_file.is_file():
            raise ValueError("Expected alpha/depth pair missing: "+tag)
        layer=source_space(layer_file,"RGBA",Image.Resampling.BILINEAR)
        depth=source_space(depth_file,"L",Image.Resampling.NEAREST)
        mask=np.asarray(layer)[...,3]>=16
        if not mask.any():
            # No predicted semantic layer, as distinct from a completely
            # occluded (nonempty generated alpha) semantic layer.
            continue
        id="st_"+tag.replace(" ","_")
        rgba_file=id+".png"
        depth_name=id+"_depth.png"
        layer.save(output/rgba_file)
        depth.save(output/depth_name)
        parts.append({"id":id,"name":tag,"role":role,
            "rgbaFile":rgba_file,"depthFile":depth_name,
            "meanDepth":float(np.median(np.asarray(depth)[mask]))/255})
    if not parts:
        raise ValueError("No reconstructed semantic layers")
    parts.sort(key=lambda part:(part["meanDepth"],part["id"]))
    return {"width":w,"height":h,"parts":parts}

def cuda_memory(torch, stage):
    # Numeric telemetry only. A failed CUDA context must not hide the original error.
    try:
        free, total = torch.cuda.mem_get_info()
        print(f"See-through CUDA {stage}: free={free//1048576} MiB / {total//1048576} MiB, "
              f"allocated={torch.cuda.memory_allocated()//1048576} MiB, "
              f"reserved={torch.cuda.memory_reserved()//1048576} MiB", flush=True)
    except Exception:
        pass

def enable_sequential_tag_cache(pipeline_type, torch):
    """Preserve the pinned pipeline's exact tags/cache/unload logic.
    Encode one tag at a time during cache initialization, keeping only CPU
    embeddings between tags. The normal inference encoder is untouched.
    """
    upstream_cache = pipeline_type.cache_tag_embeds

    def cache_tag_embeds(self, *args, **kwargs):
        encode = self.encode_cropped_prompt_77tokens
        had_override = "encode_cropped_prompt_77tokens" in vars(self)
        previous_override = vars(self).get("encode_cropped_prompt_77tokens")

        def encode_serial(prompts):
            tags = [prompts] if isinstance(prompts, str) else list(prompts)
            if not tags:
                return encode(prompts)
            embeds, pooled = [], []
            for tag in tags:
                print("See-through: caching tag " + tag, flush=True)
                torch.cuda.empty_cache()
                a, b = encode([tag])
                # Transfer immediately, rather than keeping the batch of GPU
                # hidden states alive while processing another text encoder.
                embeds.append(a.cpu())
                pooled.append(b.cpu())
                del a, b
            torch.cuda.empty_cache()
            return torch.cat(embeds, dim=0), torch.cat(pooled, dim=0)

        self.encode_cropped_prompt_77tokens = encode_serial
        try:
            cuda_memory(torch, "before tag cache")
            return upstream_cache(self, *args, **kwargs)
        finally:
            if had_override:
                self.encode_cropped_prompt_77tokens = previous_override
            else:
                del self.encode_cropped_prompt_77tokens
            cuda_memory(torch, "after tag cache")

    pipeline_type.cache_tag_embeds = cache_tag_embeds

def windows_nf4_args(root):
    # The pinned upstream's default group offload interacts badly with
    # bitsandbytes NF4 on native Windows. See upstream issues #11 and #52:
    # reversing cache/offload alone can still trigger a UNet illegal access.
    # Keep the actual NF4 weights and resident CUDA execution; never silently
    # enable the incompatible offload path or fall back to another model.
    return argparse.Namespace(quant_mode="nf4", repo_id_layerdiff=str(root/"layerdiff"),
         repo_id_depth=str(root/"marigold"),cpu_offload=False,group_offload=False)

def build_bf16_layerdiff(module, args, torch):
    """Pinned upstream BF16 builder, with native dtype on load.
    The original builder casts after from_pretrained; default float32
    can temporarily double host RAM before moving the weights to CUDA.
    Loading the same BF16 checkpoint in BF16 avoids that intermediate.
    """
    repo=args.repo_id_layerdiff
    load=dict(torch_dtype=torch.bfloat16, local_files_only=True, low_cpu_mem_usage=True)
    trans_vae=module.TransparentVAE.from_pretrained(repo,subfolder="trans_vae",**load)
    unet=module.UNetFrameConditionModel.from_pretrained(repo,subfolder="unet",**load)
    pipe=module.KDiffusionStableDiffusionXLPipeline.from_pretrained(repo,
        trans_vae=trans_vae,unet=unet,scheduler=None,**load)
    for component in (pipe.vae,pipe.trans_vae,pipe.unet,pipe.text_encoder,pipe.text_encoder_2):
        component.to(dtype=torch.bfloat16,device="cuda")
    if args.group_offload:
        pipe.enable_group_offload("cuda",num_blocks_per_group=1)
    pipe.cache_tag_embeds()
    return pipe

def build_bf16_marigold(module, args, torch):
    repo=args.repo_id_depth
    load=dict(torch_dtype=torch.bfloat16,local_files_only=True,low_cpu_mem_usage=True)
    unet=module.UNetFrameConditionModel.from_pretrained(repo,subfolder="unet",**load)
    pipe=module.MarigoldDepthPipeline.from_pretrained(repo,unet=unet,**load)
    pipe.to(device="cuda",dtype=torch.bfloat16)
    if args.group_offload:
        pipe.enable_group_offload("cuda",num_blocks_per_group=1)
    pipe.cache_tag_embeds()
    return pipe

def release_between_layerdiff_passes(pipeline_type, torch):
    upstream_call = pipeline_type.__call__
    def call(self, *args, **kwargs):
        result = upstream_call(self, *args, **kwargs)
        # Upstream returns CPU/numpy images. Release unused allocator blocks
        # before its next body/head pass; weights and outputs stay untouched.
        gc.collect()
        torch.cuda.empty_cache()
        cuda_memory(torch, "after LayerDiff pass")
        return result
    pipeline_type.__call__ = call

def inference(root, source, output, resolution, steps, precision="nf4", group_offload=False, restored=False):
    # Bound all network behavior to installation. Models are pinned offline
    # directories, with safetensors only; no arbitrary user-supplied model paths.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    os.environ["OPENBLAS_NUM_THREADS"] = "4"
    os.environ["OMP_NUM_THREADS"] = "4"
    repo = root / "upstream"
    sys.path.insert(0, str(repo/"common"))
    os.chdir(repo)
    import torch
    if not torch.cuda.is_available():
        raise RuntimeError("NVIDIA CUDA GPU and compatible driver required")
    # Create the cuBLAS handle before the quantized checkpoints occupy VRAM.
    # A tiny, real matrix multiply checks the allocator and CUDA driver.
    cuda_memory(torch, "before warmup")
    with torch.inference_mode():
        warmup = torch.ones((16, 16), device="cuda", dtype=torch.float32)
        warmup_result = warmup @ warmup
        torch.cuda.synchronize()
        del warmup, warmup_result
    torch.cuda.empty_cache()
    cuda_memory(torch, "after warmup")
    spec = importlib.util.spec_from_file_location("wd_pinned_see_through", repo/"inference/scripts/inference_psd_quantized.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    # Match the author's NF4 model and scheduler. Use verified local
    # checkpoint paths and the native Windows-compatible resident CUDA mode.
    from modules.layerdiffuse import diffusers_kdiffusion_sdxl
    diffusers_kdiffusion_sdxl.LAYERDIFF3D_REPO_ID = str(root/"layerdiff")
    enable_sequential_tag_cache(diffusers_kdiffusion_sdxl.KDiffusionStableDiffusionXLPipeline, torch)
    release_between_layerdiff_passes(diffusers_kdiffusion_sdxl.KDiffusionStableDiffusionXLPipeline, torch)
    if precision == "bf16":
        if not torch.cuda.is_bf16_supported():
            raise RuntimeError("BF16 requires hardware bfloat16 support (NVIDIA Ampere or newer)")
        args = argparse.Namespace(quant_mode="none", repo_id_layerdiff=str(root/"layerdiff"),
            repo_id_depth=str(root/"marigold"), cpu_offload=False, group_offload=group_offload)
        print(f"See-through: BF16 CUDA (group_offload={group_offload})", flush=True)
    elif precision == "nf4" and not group_offload:
        args = windows_nf4_args(root)
        print("See-through: Windows NF4 resident CUDA (group offload disabled)", flush=True)
    else:
        raise ValueError("Unsupported See-through precision/offload combination")
    generated = output / "generated"
    generated.mkdir(parents=True, exist_ok=True)
    with torch.inference_mode():
        print("See-through: LayerDiff 3D body and head", flush=True)
        pipeline = build_bf16_layerdiff(module,args,torch) if precision=="bf16" else module.build_layerdiff_pipeline(args)
        cuda_memory(torch, "LayerDiff loaded")
        module.run_layerdiff(pipeline,str(source),str(generated),42,steps,resolution)
        del pipeline
        gc.collect()
        torch.cuda.empty_cache()
        print("See-through: Marigold relative depth", flush=True)
        pipeline = build_bf16_marigold(module,args,torch) if precision=="bf16" else module.build_marigold_pipeline(args)
        cuda_memory(torch, "Marigold loaded")
        module.run_marigold(pipeline,str(source),str(generated),42,768)
        del pipeline
        gc.collect()
        torch.cuda.empty_cache()
    return (project_restored if restored else project_masks)(source, generated/source.stem, output)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--root",type=Path,required=True)
    parser.add_argument("--source",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    parser.add_argument("--resolution",type=int,choices=[512,1024,1280],default=1280)
    parser.add_argument("--smoke",action="store_true",help="Installer smoke test uses the same 30 inference steps")
    parser.add_argument("--precision",choices=["nf4","bf16"],default="nf4")
    parser.add_argument("--group_offload",action="store_true")
    parser.add_argument("--restored",action="store_true",help="Keep full RGBA and per-part depth in source coordinates")
    options=parser.parse_args()
    result=inference(options.root.resolve(),options.source.resolve(),options.output.resolve(),options.resolution,30,options.precision,options.group_offload,options.restored)
    (options.output/"result.json").write_text(json.dumps(result,ensure_ascii=False),encoding="utf-8")

if __name__=="__main__":
    main()
