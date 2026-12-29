import {realcuganEngine} from './realcugan.mjs';
import {anime6bEngine} from './anime6b.mjs';
import {seeEngine,seeBF16Engine} from './see-through-catalog.mjs';
// Immutable data-only ONNX exports. HF LFS oids are SHA-256 hashes of these exact bytes.
// EfficientSAM: author's Space linked by yformer/EfficientSAM; conversion by Kentaro Wada.
// SAM2.1: Meta Apache-2.0 models exported by Viet-Anh Nguyen (samexporter/AnyLabeling).
const efficientRepo = "https://huggingface.co/spaces/yunyangx/EfficientSAM";
const efficientRev = "d8dbb1eee73bfb3392aa6f6e8944aeb13f3f4036";
const samRepo = "https://huggingface.co/vietanhdev/segment-anything-2.1-onnx-models";
const samRev = "6a3ac868340a3196a349050a6efae22a5acc0330";
const artifact = (repo, revision, name, size, sha256, destination) =>
  ({ url: `${repo}/resolve/${revision}/${name}?download=true`, size, sha256, name, destination });

const efficient = {
  id: "efficientsam-ti",
  name: "EfficientSAM-Ti (CPU)",
  family: "efficientsam",
  requirements: "CPU 64-bit / RAM 8–16 GB 권장 · GPU 불필요",
  sourceUrl: `${efficientRepo}/tree/${efficientRev}`,
  officialUrl: "https://github.com/yformer/EfficientSAM",
  license: "Apache-2.0",
  files: [
    artifact(efficientRepo, efficientRev, "efficientsam_ti_encoder.onnx", 24799761, "84ed466ffcc5c1f8d08409bc34a23bb364ab2c15e402cb12d4335a42be0e0951", "encoder.onnx"),
    artifact(efficientRepo, efficientRev, "efficientsam_ti_decoder.onnx", 16565728, "a62f8fa5ea080447c0689418d69e58f1e83e0b7adf9c142e2bd9bcc8045c0b11", "decoder.onnx"),
  ],
};
const sam = (id, label, suffix, size, hash, requirement) => ({
  id, name: `SAM 2.1 Hiera-${label}`, family: "sam2", requirements: requirement,
  sourceUrl: `${samRepo}/tree/${samRev}`, officialUrl: "https://github.com/facebookresearch/sam2", license: "Apache-2.0",
  archive: artifact(samRepo, samRev, `sam2.1_hiera_${suffix}_20260221.zip`, size, hash, "model.zip"),
  archivePrefix: `sam2.1_hiera_${suffix}`,
});
export const engines = [
  efficient,
  sam("sam2-1-tiny","Tiny","tiny",116507723,"c602cb3f6fd297312a415f885f0df3f0eef9fbb334b069c9d30e828f2ae7c69a","RAM 8–16 GB / DirectX 12 GPU 4 GB 권장 · CPU 가능"),
  sam("sam2-1-small","Small","small",142896844,"7c232acd0a95053704aa2ae9f9a3e8f9e93899fa51335b14d38e34bb7267973d","RAM 8–16 GB / DirectX 12 GPU 4 GB 권장 · CPU 가능"),
  sam("sam2-1-base-plus","Base+","base_plus",271998747,"389a2b0ba3209e4352887651d794a79e7518b186d85bd640b032ad6d5bee089a","RAM 16 GB / DirectX 12 GPU 6 GB 권장 · CPU 가능"),
  sam("sam2-1-large","Large","large",805244997,"07c8a5e445414529f0120f5d1c5699f3a70c38b217c249d699fa1308ef1645af","RAM 16 GB 이상 / DirectX 12 GPU 8 GB 권장 · CPU 느림"),
  seeEngine,seeBF16Engine,anime6bEngine,realcuganEngine,
];
export const downloadBytes = engine => engine.archive?.size ?? engine.files.reduce((s,f)=>s+f.size,0);

// SHA-256 of each actual ONNX file, independently computed from its pinned,
// fully verified zip. The install marker is not authoritative for model identity.
export const extractedModels = {
  "sam2-1-tiny":{
    "encoder.onnx":{size:109471931,sha256:"667384d1e686de6828b841ac8a24db0fafa2b3452494225f82eeedac56141230"},
    "decoder.onnx":{size:16519561,sha256:"c40f5aa7d37b681cd500481a85d44839fd81c93dce1e86271a2c866470d22105"},
  },
  "sam2-1-small":{
    "encoder.onnx":{size:138018779,sha256:"275013f35a03fcf9d9f32f0490bfb7acd8b8fb86f145ba173123eb3886c8d4b2"},
    "decoder.onnx":{size:16519569,sha256:"d158eb26a43d39eed23ef677d6826d17eb9eda951921f9a252fa5d36d871b57d"},
  },
  "sam2-1-base-plus":{
    "encoder.onnx":{size:277472669,sha256:"c4623a452f35ef9890b6b18df0699974524f0eace9cf029a5f9bbd654d911a4a"},
    "decoder.onnx":{size:16519587,sha256:"94ac44cc552540748c7d9e65d81c2f5b39a32111638d1447d214accfdcdf2064"},
  },
  "sam2-1-large":{
    "encoder.onnx":{size:852451097,sha256:"f18538735868c076b715d5abbdf1a9d5fb4b0939c00be9db42d6b3808cdd3251"},
    "decoder.onnx":{size:16519627,sha256:"014ac31e9037238ee027d6399d932dafe80c15ae711aee564976b94383b4ffa1"},
  },
};
