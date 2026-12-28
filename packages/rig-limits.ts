// Shared limits for the complete visible-cut / occlusion / rig / playback pipeline.
// The local SAM CLI currently accepts 64 prompts. One optional residual/base
// part is separate from the semantic plan, and every flexible mesh can add a tip.
export const MAX_SEMANTIC_PARTS = 64
export const RIG_MAX_PARTS = MAX_SEMANTIC_PARTS + 1
export const RIG_MAX_IMAGES = RIG_MAX_PARTS + 16 // motion-only texture variants
export const RIG_MAX_BONES = 1 + 2 * RIG_MAX_PARTS
export const SAM_MAX_TOTAL_PIXELS = 192_000_000
