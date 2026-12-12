// server/src/utils/llmService.ts
// LLM service for Kontext's AI features, backed by Google Gemini (@google/genai).
//
// Provider selection (environment only — no secrets in code):
//   LLM_PROVIDER=gemini  (default) -> real Gemini calls; requires GEMINI_API_KEY
//   LLM_PROVIDER=mock              -> deterministic, extraction-based stubs for
//                                     offline/dev with no network or key.
// If a real provider is selected but its key is missing, getGeminiClient() throws
// — we never silently fall back to mock on misconfiguration.

import { getGeminiClient, getChatModel } from './geminiClient';
import { extractionSchema, Extraction } from '../validators/ingestion';

export type IngestSource = 'github' | 'jira' | 'slack';

export interface ContextSource {
    id: string;
    type: 'decision' | 'failure';
    title: string;
    text: string;
}

interface SummaryRequest {
    text: string;
    maxWords?: number;
    context?: 'decision' | 'failure' | 'general';
}

type Provider = 'gemini' | 'mock';

function resolveProvider(): Provider {
    const p = (process.env.LLM_PROVIDER || 'gemini').toLowerCase();
    if (p === 'gemini' || p === 'mock') return p;
    throw new Error(`Unsupported LLM_PROVIDER "${p}". Use "gemini" (default) or "mock".`);
}

// Gemini 3.x flash models are "thinking" models: internal reasoning tokens are
// drawn from maxOutputTokens BEFORE any visible text. A tight cap (e.g. 700) can
// be consumed entirely by thinking, yielding an empty response that then looks
// like a refusal/noise. We add generous headroom so the visible answer always
// fits. Callers pass the size of the ANSWER they want; we add the thinking pad.
const THINKING_HEADROOM = 6000;

/**
 * Low-level single-shot text completion via Gemini.
 * `json: true` asks the model for application/json output (used by the
 * structured insight/analysis helpers below).
 */
async function geminiComplete(
    prompt: string,
    opts?: { system?: string; maxOutputTokens?: number; temperature?: number; json?: boolean }
): Promise<string> {
    const ai = await getGeminiClient();
    // Budget = requested answer size + thinking headroom (default answer 1024).
    const answerBudget = opts?.maxOutputTokens ?? 1024;
    const maxOutputTokens = answerBudget + THINKING_HEADROOM;
    const response = await ai.models.generateContent({
        model: getChatModel(),
        contents: prompt,
        config: {
            temperature: opts?.temperature ?? 0.2,
            maxOutputTokens,
            ...(opts?.system ? { systemInstruction: opts.system } : {}),
            ...(opts?.json ? { responseMimeType: 'application/json' } : {})
        }
    });
    const text = (response.text || '').trim();
    if (!text) {
        // Distinguish a truncated-by-thinking empty from a real refusal for logs.
        const finish = response.candidates?.[0]?.finishReason;
        console.warn(`[geminiComplete] empty response (finishReason=${finish}, budget=${maxOutputTokens})`);
    }
    return text;
}

/**
 * Generate a concise AI summary. Accepts either a string or a SummaryRequest
 * (kept for backward compatibility with existing callers).
 */
export async function generateAISummary(request: SummaryRequest | string, maxWords?: number): Promise<string> {
    const text = typeof request === 'string' ? request : request.text;
    const words = typeof request === 'string' ? maxWords || 15 : request.maxWords || 15;
    const context = typeof request === 'object' ? request.context || 'general' : 'general';

    if (!text || !text.trim()) return '';
    if (resolveProvider() === 'mock') return generateMockSummary(text, words);

    const system =
        `You are a concise summarizer for software ${context} records. ` +
        `Reply with a single plain-text summary of at most ${words} words. ` +
        `No preamble, no markdown, no surrounding quotes.`;
    const out = await geminiComplete(text, { system, maxOutputTokens: Math.max(32, words * 4) });
    // Empty-response guard (e.g. safety block): fall back to an extraction of the
    // SAME input text — this is not a provider fallback, just best-effort output.
    return out || generateMockSummary(text, words);
}

export async function askContext(input: {
    project: { name: string; description: string | null };
    query: string;
    sources: ContextSource[];
}): Promise<string> {
    if (input.sources.length === 0) {
        return 'This is not defined in the current project context. Add a decision or failure that addresses this question, or ask about a documented project topic.';
    }

    if (resolveProvider() === 'mock') {
        const references = input.sources.slice(0, 3).map((source) => `${source.type}: ${source.title}`);
        return `Relevant Context: ${references.join('; ')}\nAnswer: The current project context contains related records, but a configured AI provider is needed for a synthesized answer.\nRisk/Note: Review the referenced records before making a decision.`;
    }

    const context = input.sources
        .map((source, index) => `[${index + 1}] ${source.type.toUpperCase()}: ${source.title}\n${source.text}`)
        .join('\n\n');
    const system =
        'You are Kontext, a context-bound project intelligence assistant. ' +
        'Use ONLY the project metadata and records provided in the prompt. Never invent facts, ' +
        'external recommendations, or records. If the records are insufficient, say exactly: ' +
        '"This is not defined in the current project context" and ask for more detail. ' +
        'Reference records by their [number]. Keep the response concise and use this format when relevant: ' +
        'Relevant Context, Answer, Risk/Note.';
    const prompt =
        `Project: ${input.project.name}\n` +
        `Description: ${input.project.description || 'No project description'}\n` +
        `Question: ${input.query}\n\n` +
        `Retrieved project records:\n${context}`;

    return (await geminiComplete(prompt, { system, maxOutputTokens: 700 })) ||
        'This is not defined in the current project context. The assistant could not produce a grounded answer.';
}

/**
 * Contextual insights for a decision. Real Gemini path returns structured JSON;
 * mock path returns a deterministic summary with empty arrays.
 */
export async function generateDecisionInsights(decision: {
    title: string;
    rationale: string;
    constraints: string[];
    alternatives: string[];
}): Promise<{ summary: string; risks: string[]; recommendations: string[] }> {
    const seedText = `${decision.title}. ${decision.rationale}`;
    if (resolveProvider() === 'mock') {
        return { summary: generateMockSummary(seedText, 20), risks: [], recommendations: [] };
    }

    const system =
        'You are a senior software architect reviewing a technical/product decision. ' +
        'Return STRICT JSON with this exact shape and nothing else: ' +
        '{"summary": string (<=25 words), "risks": string[] (2-4 concise risks), ' +
        '"recommendations": string[] (2-4 concrete, actionable recommendations)}.';
    const prompt =
        `Title: ${decision.title}\n` +
        `Rationale: ${decision.rationale}\n` +
        `Constraints: ${(decision.constraints || []).join('; ') || 'none'}\n` +
        `Alternatives considered: ${(decision.alternatives || []).join('; ') || 'none'}`;

    const raw = await geminiComplete(prompt, { system, json: true, maxOutputTokens: 600 });
    const parsed = safeJsonObject(raw);
    return {
        summary: asString(parsed.summary) || generateMockSummary(seedText, 20),
        risks: asStringArray(parsed.risks),
        recommendations: asStringArray(parsed.recommendations)
    };
}

/**
 * Root-cause / prevention analysis for a failure. Same real-vs-mock split.
 */
export async function generateFailureAnalysis(failure: {
    title: string;
    whatFailed: string;
    whyFailed: string;
}): Promise<{ summary: string; rootCauses: string[]; preventionSteps: string[] }> {
    const seedText = `${failure.title}. ${failure.whyFailed}`;
    if (resolveProvider() === 'mock') {
        return { summary: generateMockSummary(seedText, 20), rootCauses: [], preventionSteps: [] };
    }

    const system =
        'You are a staff engineer running a blameless post-mortem. ' +
        'Return STRICT JSON with this exact shape and nothing else: ' +
        '{"summary": string (<=25 words), "rootCauses": string[] (2-4 items), ' +
        '"preventionSteps": string[] (2-4 concrete, actionable steps)}.';
    const prompt =
        `Title: ${failure.title}\n` +
        `What failed: ${failure.whatFailed}\n` +
        `Why it failed: ${failure.whyFailed}`;

    const raw = await geminiComplete(prompt, { system, json: true, maxOutputTokens: 600 });
    const parsed = safeJsonObject(raw);
    return {
        summary: asString(parsed.summary) || generateMockSummary(seedText, 20),
        rootCauses: asStringArray(parsed.rootCauses),
        preventionSteps: asStringArray(parsed.preventionSteps)
    };
}

/**
 * Classify a raw ingested event (PR/issue/ticket/chat text) into exactly one of
 * decision | failure | noise and, when it's a decision/failure, extract the
 * structured fields the DB needs. This is the shared brain of Phases 3–5.
 *
 * `source` tunes strictness: Slack chatter is mostly noise, so the prompt biases
 * hard toward `noise` there; GitHub/Jira are already curated and can be trusted
 * more. The real path validates Gemini's JSON against `extractionSchema` and, when
 * the MODEL returns something unparseable/invalid, degrades safely to
 * `{ kind: 'noise' }` — we never fabricate a record from a junk response.
 *
 * Configuration/auth/network errors are NOT swallowed: they propagate so the
 * caller (extractionWorker) records them on RawEvent.error. Turning a missing
 * GEMINI_API_KEY into "noise" would silently mislabel every event as nothing —
 * exactly the "no silent fallback on misconfig" rule this project holds.
 */
export async function extractKnowledge(
    text: string,
    opts: { source: IngestSource }
): Promise<Extraction> {
    const clean = (text || '').trim();
    if (!clean) return { kind: 'noise' };
    if (resolveProvider() === 'mock') return mockExtract(clean);

    const strictness =
        opts.source === 'slack'
            ? 'This text is a chat message/thread. MOST chat is noise — casual talk, ' +
              'questions, status pings. Only classify as decision/failure when a concrete ' +
              'technical or product decision was made, or a real failure/incident is described.'
            : 'This text comes from a merged pull request or a closed issue/ticket. It is ' +
              'more likely to contain a real decision or failure, but still return noise for ' +
              'chores, typo fixes, dependency bumps, and pure process chatter.';

    const system =
        'You extract durable engineering knowledge from developer activity. ' +
        'Classify the input as EXACTLY ONE of: "decision", "failure", or "noise". ' +
        strictness +
        ' Return STRICT JSON and NOTHING else, using one of these shapes:\n' +
        '{"kind":"decision","title":string,"content":string,"rationale":string,' +
        '"tags":string[],"constraints":string[],"alternatives":string[]}\n' +
        '{"kind":"failure","title":string,"whatFailed":string,"whyFailed":string}\n' +
        '{"kind":"noise"}\n' +
        'title must be a short (<=12 word) human-readable summary. Prefer "noise" when unsure.';

    // Let config/auth/network errors propagate — the worker records them on
    // RawEvent.error instead of silently labelling the event "noise".
    const raw = await geminiComplete(clean, { system, json: true, maxOutputTokens: 700 });

    // From here down, only the MODEL's own output is in play: an empty or
    // unparseable/invalid response degrades to noise (we won't invent a record).
    const parsed = safeJsonObject(raw);
    const result = extractionSchema.safeParse(parsed);
    if (result.success) return result.data;
    return { kind: 'noise' };
}

// --- Mock / extraction helpers -------------------------------------------------

/**
 * Deterministic, LLM-free classifier for LLM_PROVIDER=mock and offline tests.
 * Keyword heuristics only — good enough to exercise the ingestion pipeline
 * end-to-end without a network call or API key.
 */
export function mockExtract(text: string): Extraction {
    const clean = (text || '').trim();
    if (!clean) return { kind: 'noise' };

    const lower = clean.toLowerCase();
    const failureHit = /\b(fail(ed|ure|s)?|bug|broke(n)?|incident|outage|rollback|regression|crash|postmortem|post-mortem)\b/.test(
        lower
    );
    const decisionHit = /\b(decid(e|ed|es)|chose|choose|adopt(ed)?|migrat(e|ed|ion)|standardi[sz]e[d]?|switch(ed)? to|we will use|going with)\b/.test(
        lower
    );

    const title = firstLine(clean, 12);

    if (failureHit && !decisionHit) {
        return { kind: 'failure', title, whatFailed: firstSentence(clean), whyFailed: '' };
    }
    if (decisionHit) {
        return {
            kind: 'decision',
            title,
            content: firstSentence(clean),
            rationale: '',
            tags: [],
            constraints: [],
            alternatives: []
        };
    }
    return { kind: 'noise' };
}

/** First `maxWords` words of the first non-empty line — used as a mock title. */
function firstLine(text: string, maxWords: number): string {
    const line = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l.length > 0) || text;
    const words = line.split(/\s+/);
    return words.length <= maxWords ? line : words.slice(0, maxWords).join(' ');
}

/** First sentence of the text (bounded), used for mock content/whatFailed. */
function firstSentence(text: string): string {
    const s = text.split(/[.!?]\s/)[0].trim();
    return s.length > 280 ? s.slice(0, 280) : s;
}

/**
 * Deterministic, LLM-free summary: first sentence, truncated to maxWords.
 * Used when LLM_PROVIDER=mock and as an empty-response guard.
 */
function generateMockSummary(text: string, maxWords: number): string {
    const sentences = text
        .split(/[.!?]+/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
    if (sentences.length === 0) return text.substring(0, 100);

    const firstSentence = sentences[0];
    const words = firstSentence.split(/\s+/);
    if (words.length <= maxWords) return firstSentence;
    return words.slice(0, maxWords).join(' ') + '...';
}

// --- Defensive JSON coercion for structured responses -------------------------

function safeJsonObject(raw: string): Record<string, unknown> {
    if (!raw) return {};
    // Strip accidental markdown code fences before parsing.
    const cleaned = raw
        .replace(/^\s*```(?:json)?/i, '')
        .replace(/```\s*$/i, '')
        .trim();
    try {
        const parsed = JSON.parse(cleaned);
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
        return {};
    }
}

function asString(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function asStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    return value.map((v) => (typeof v === 'string' ? v.trim() : String(v))).filter((v) => v.length > 0);
}
