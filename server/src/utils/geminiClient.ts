// server/src/utils/geminiClient.ts
// Shared Google Gemini client (@google/genai) for chat + embeddings.
//
// The API key is read from the environment ONLY (GEMINI_API_KEY) and never
// hardcoded. All getters read process.env at call-time (not module-load time)
// because dotenv.config() in index.ts runs after the import graph is evaluated.

import type { GoogleGenAI } from '@google/genai' with { "resolution-mode": "import" };

let client: GoogleGenAI | null = null;
let clientKey: string | undefined;

/**
 * Lazily construct (and cache) the GoogleGenAI client.
 * Throws if GEMINI_API_KEY is missing so real-provider misconfig fails loudly
 * instead of silently degrading. Use LLM_PROVIDER=mock for offline/dev.
 */
export async function getGeminiClient(): Promise<GoogleGenAI> {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error(
            'GEMINI_API_KEY is not set. Provide it in the environment, or set LLM_PROVIDER=mock for offline/dev.'
        );
    }
    // Rebuild if the key changed between calls (e.g. tests swapping env).
    if (!client || clientKey !== apiKey) {
        const { GoogleGenAI } = await import('@google/genai');
        client = new GoogleGenAI({ apiKey });
        clientKey = apiKey;
    }
    return client;
}

export function getChatModel(): string {
    // Default must be a currently-served model: gemini-2.5-flash is retired for
    // new API keys (calls 404 even though it still appears in ListModels).
    return process.env.GEMINI_MODEL || 'gemini-3.6-flash';
}

export function getEmbeddingModel(): string {
    return process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
}

export function getEmbeddingDim(): number {
    const dim = Number(process.env.EMBEDDING_DIM || 768);
    return Number.isFinite(dim) && dim > 0 ? dim : 768;
}
