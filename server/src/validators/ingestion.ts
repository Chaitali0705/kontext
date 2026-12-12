// server/src/validators/ingestion.ts
// Zod schemas for the LLM extraction step of auto-ingestion. A RawEvent's text
// is classified into exactly one of: a Decision, a Failure, or noise. The LLM is
// asked for JSON matching one of these shapes; we validate before touching the DB.

import { z } from 'zod';

export const extractedDecisionSchema = z.object({
    kind: z.literal('decision'),
    title: z.string().min(1),
    content: z.string().default(''),
    rationale: z.string().default(''),
    tags: z.array(z.string()).default([]),
    constraints: z.array(z.string()).default([]),
    alternatives: z.array(z.string()).default([])
});

export const extractedFailureSchema = z.object({
    kind: z.literal('failure'),
    title: z.string().min(1),
    whatFailed: z.string().default(''),
    whyFailed: z.string().default('')
});

export const extractedNoiseSchema = z.object({
    kind: z.literal('noise')
});

export const extractionSchema = z.discriminatedUnion('kind', [
    extractedDecisionSchema,
    extractedFailureSchema,
    extractedNoiseSchema
]);

export type Extraction = z.infer<typeof extractionSchema>;
export type ExtractedDecision = z.infer<typeof extractedDecisionSchema>;
export type ExtractedFailure = z.infer<typeof extractedFailureSchema>;
