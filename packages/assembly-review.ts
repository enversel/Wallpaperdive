import { z } from 'zod'
import { assemblyPlan } from './assembly.ts'

export const reviewVerdict=z.enum(['pass','needs_revision','uncertain'])
export const reviewArea=z.enum(['silhouette','face','eyes','joints','overlap','hierarchy','props','proportions','z_order','other'])
export const reviewSeverity=z.enum(['info','minor','major'])
export const reviewFinding=z.strictObject({
 area:reviewArea,severity:reviewSeverity,
 // This is untrusted model text rendered as plain text, never a command.
 detail:z.string().trim().min(1).max(240).regex(/^[^\x00-\x1f\x7f]+$/),
})
const reportFields={verdict:reviewVerdict,findings:z.array(reviewFinding).min(1).max(12)}
/** This is the strict model output contract. The server parses an optional
 * suggested plan separately so an invalid proposal cannot silently pass. */
export const modelAssemblyReview=z.strictObject({...reportFields,suggestedPlan:assemblyPlan.optional()})
export const modelAssemblyReviewEnvelope=z.strictObject({...reportFields,suggestedPlan:z.unknown().optional()})
const dimensions=z.strictObject({width:z.int().min(1).max(16384),height:z.int().min(1).max(16384)})
export const assemblyReview=z.strictObject({
 ...reportFields,
 suggestedPlan:assemblyPlan.optional(),
 suggestionRejected:z.literal(true).optional(),
 evidence:z.strictObject({
  original:dimensions.extend({transparent:z.boolean()}),
  sheet:dimensions,composite:dimensions,
  // Meaningful only if the checked source actually has transparent background.
  silhouetteIoU:z.number().min(0).max(1).optional(),
 }),
})
export type AssemblyReview=z.infer<typeof assemblyReview>
