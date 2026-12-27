# Local segmentation engines

The launcher installs one or more optional engines directly into
`%LOCALAPPDATA%\Wallpaperdive\Engines` on Windows, separate from the Git project.
On Linux the default is `$XDG_DATA_HOME/Wallpaperdive/Engines` (or
`~/.local/share/Wallpaperdive/Engines`). For development, set the absolute
`WALLPAPERDIVE_ENGINES_DIR` outside the checkout. Never set it to a symlink.
The model weights are not part of this repository, export, or project backup.
The selected engine is stored in `selection.json` in that external directory.
Updating source code does not remove installed models. Old damaged managed
installations are preserved as backup directories; unrecognized directories
are not overwritten. Downloads need additional temporary disk space.

| Model | Download (model files, decimal MB) | Suggested hardware (estimate) |
| --- | ---: | --- |
| EfficientSAM-Ti | 41.4 | 64-bit CPU, 8–16 GB RAM, no GPU |
| SAM2.1 Hiera-Tiny | 116.5 | 8–16 GB RAM, optional 4 GB DirectX 12 GPU |
| SAM2.1 Hiera-Small | 142.9 | 8–16 GB RAM, optional 4 GB DirectX 12 GPU |
| SAM2.1 Hiera-Base+ | 272.0 | 16 GB RAM, optional 6 GB DirectX 12 GPU |
| SAM2.1 Hiera-Large | 805.2 | 16 GB+ RAM, optional 8 GB DirectX 12 GPU |

The first install also adds a pinned local ONNX Runtime, sharp and ZIP reader
via npm. This needs additional storage and network access; no Python, API key or
external inference service is required. Runtime installation uses npm's lockfile
with integrity checking and skips lifecycle scripts. Each model download is
pinned to an immutable source revision and SHA-256 byte length. The installer
performs actual image-encoder and mask-decoder inference before publishing an
installed engine. On every list/select/predict, model files are integrity checked.
Incomplete downloads and inference failures do not mark a model installed.
The first verified install is selected automatically. The launcher allows
selection of another verified model. Model files come from ONNX exports rather
than executable Python checkpoints; no model-provided code is loaded.

EfficientSAM uses CPU. SAM2.1 attempts bundled DirectML on Windows only when
the installed ONNX Runtime reports it, and retries CPU if necessary. DirectML
sessions permit CPU graph fallback. Linux uses CPU. Set
`WALLPAPERDIVE_SAM_CPU=1` to force CPU. Hardware requirements are estimates,
not measured minimums, and the Windows GPU path has not been benchmarked.
A local Linux CPU verification on a 1086×1448 reference image with three prompts
completed in ~2.5 seconds (EfficientSAM-Ti) and ~3.9 seconds (SAM2.1 Tiny),
including mask PNG output but excluding download. These are not guarantees
of speed or segmentation quality on other devices. Small/Base+/Large also passed actual local CPU encoder/decoder smoke tests
on their verified ONNX files. Their full Windows install and GPU path remain
unverified; each installed model must pass its own local inference test
before becoming selectable.

## Local CLI contract

- `node scripts/segmentation-engine.mjs list`: JSON catalog and selected ID.
- `node scripts/segmentation-engine.mjs install efficientsam-ti`: download,
  verify, smoke test, and atomically publish. Other IDs are
  `sam2-1-tiny`, `sam2-1-small`, `sam2-1-base-plus`, `sam2-1-large`.
- `node scripts/segmentation-engine.mjs select sam2-1-tiny`: persist selection.
- `node scripts/segmentation-engine.mjs predict request.json response.json`:
  local inference. Request format:
  `{"engineId":"sam2-1-tiny","imagePath":"/absolute/source.png","parts":[{"id":"part1","box":[10,20,100,200],"points":[[35,50,1],[95,190,0]]}]}`.
  Pixel coordinates refer to the original source image. Points are optional.
  It encodes the image once, then runs box/point prompts per part. Response:
  `{"width":1086,"height":1448,"parts":[{"id":"part1","maskPath":"/absolute/output/mask-000.png","score":0.95}],"engineId":"sam2-1-tiny","provider":"cpu"}`.
  Output masks are grayscale PNG at the original dimensions with binary foreground.
  No pixels are regenerated or displaced by this command. The source is never
  modified or uploaded. Semantic layer ownership, occlusion ordering and
  hidden-region restoration are distinct later stages; SAM quality depends on
  prompt quality and does not guarantee correct semantic boundaries.

## Attribution and licenses

The engine catalog contains exact artifact revisions, byte lengths and SHA-256
hashes. License terms for the downloaded models/conversions apply separately
from Wallpaperdive's MIT license.

- [EfficientSAM (Apache-2.0)](https://github.com/yformer/EfficientSAM),
  ONNX export hosted in the [author's EfficientSAM
  Space](https://huggingface.co/spaces/yunyangx/EfficientSAM/tree/d8dbb1eee73bfb3392aa6f6e8944aeb13f3f4036).
- [Meta Segment Anything 2 (Apache-2.0)](https://github.com/facebookresearch/sam2),
  SAM2.1 ONNX exports by Viet-Anh Nguyen in
  [SAM2.1 ONNX models](https://huggingface.co/vietanhdev/segment-anything-2.1-onnx-models/tree/6a3ac868340a3196a349050a6efae22a5acc0330).
- [ONNX Runtime (MIT)](https://github.com/microsoft/onnxruntime),
  [sharp (Apache-2.0)](https://github.com/lovell/sharp),
  [yauzl (MIT)](https://github.com/thejoshwolfe/yauzl);
  package dependencies include their individual notices and licenses.

See-through 옵션: [로컬 CUDA 엔진 설치 및 원본 마스크 워크플로](SEE-THROUGH.md).
