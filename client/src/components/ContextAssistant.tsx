import { useState } from 'react';
import type { FormEvent } from 'react';
import { Bot, LoaderCircle, Send, X } from 'lucide-react';
import { aiService, getApiErrorMessage } from '../services/api';
import type { ContextAnswer } from '../services/api';
import type { Context } from '../types';

interface ContextAssistantProps {
    context: Context;
    onClose: () => void;
}

export default function ContextAssistant({ context, onClose }: ContextAssistantProps) {
    const [query, setQuery] = useState('');
    const [answer, setAnswer] = useState<ContextAnswer | null>(null);
    const [error, setError] = useState('');
    const [isLoading, setIsLoading] = useState(false);

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        if (!query.trim() || isLoading) return;

        setIsLoading(true);
        setError('');
        try {
            setAnswer(await aiService.ask(context.id, query.trim()));
            setQuery('');
        } catch (requestError) {
            setError(getApiErrorMessage(requestError));
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <aside className="fixed right-6 bottom-6 z-30 w-[min(420px,calc(100vw-2rem))] rounded-3xl border border-black/10 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-black/10 bg-[#1C1C1E] text-white">
                <div className="flex items-center gap-3">
                    <Bot className="w-5 h-5 text-[#FFAA33]" />
                    <div>
                        <h2 className="font-bold">Project Assistant</h2>
                        <p className="text-xs text-white/60 truncate max-w-[250px]">Grounded in {context.name}</p>
                    </div>
                </div>
                <button onClick={onClose} className="p-1 rounded-lg hover:bg-white/10" title="Close assistant" aria-label="Close assistant">
                    <X className="w-5 h-5" />
                </button>
            </div>

            <div className="max-h-[min(52vh,480px)] overflow-y-auto p-5 space-y-4">
                {!answer && !error && (
                    <p className="text-sm leading-relaxed text-[#636366]">
                        Ask about documented decisions, constraints, failures, or project history. The assistant will stay within this project&apos;s context.
                    </p>
                )}
                {answer && (
                    <div className="space-y-4">
                        <div className="whitespace-pre-wrap text-sm leading-relaxed text-[#1C1C1E]">{answer.answer}</div>
                        {(answer.relevantDecisions.length > 0 || answer.relevantFailures.length > 0) && (
                            <div className="border-t border-black/10 pt-3">
                                <p className="text-xs font-bold uppercase tracking-wider text-[#8E8E93] mb-2">Referenced records</p>
                                <div className="space-y-1 text-xs text-[#636366]">
                                    {answer.relevantDecisions.map((item) => <p key={item.id}>Decision: {item.title}</p>)}
                                    {answer.relevantFailures.map((item) => <p key={item.id}>Failure: {item.title}</p>)}
                                </div>
                            </div>
                        )}
                    </div>
                )}
                {error && <p className="text-sm text-[#FF3B30]">{error}</p>}
            </div>

            <form onSubmit={handleSubmit} className="p-4 border-t border-black/10 flex gap-2">
                <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Ask about this project..."
                    maxLength={2000}
                    className="min-w-0 flex-1 rounded-2xl bg-[#F2F2F7] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#FF9500]"
                    disabled={isLoading}
                />
                <button type="submit" disabled={isLoading || !query.trim()} className="w-11 h-11 shrink-0 rounded-full bg-[#FF9500] text-white grid place-items-center disabled:opacity-40" title="Ask assistant" aria-label="Ask assistant">
                    {isLoading ? <LoaderCircle className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                </button>
            </form>
        </aside>
    );
}