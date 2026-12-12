import { useEffect, useState } from 'react';
import { Github, Link2, Plus, Trash2 } from 'lucide-react';
import { useParams } from 'react-router-dom';
import MainLayout from '../components/MainLayout';
import { getApiErrorMessage, sourceService, type IngestionSource } from '../services/api';
import { useContextStore } from '../store/useContextStore';

const sourceLabels: Record<IngestionSource['source'], string> = {
  github: 'GitHub repository',
  jira: 'Jira project key',
  slack: 'Slack channel ID'
};

export default function SourceManagementPage() {
  const { contextId } = useParams<{ contextId: string }>();
  const store = useContextStore();
  const [sources, setSources] = useState<IngestionSource[]>([]);
  const [source, setSource] = useState<IngestionSource['source']>('github');
  const [externalKey, setExternalKey] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);

  const context = store.contexts.find((item) => item.id === contextId) || store.activeContext;

  useEffect(() => {
    if (!contextId) return;
    const selected = store.contexts.find((item) => item.id === contextId);
    if (selected && selected.id !== store.activeContext?.id) store.setActiveContext(selected);
    sourceService.list(contextId).then(setSources).catch((requestError) => setError(getApiErrorMessage(requestError))).finally(() => setIsLoading(false));
  }, [contextId, store.contexts, store.activeContext?.id]);

  const addSource = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!contextId || !externalKey.trim()) return;
    setIsSaving(true);
    setError('');
    try {
      const created = await sourceService.create(contextId, source, externalKey.trim());
      setSources((current) => [created, ...current]);
      setExternalKey('');
    } catch (requestError) {
      setError(getApiErrorMessage(requestError));
    } finally {
      setIsSaving(false);
    }
  };

  const toggleSource = async (item: IngestionSource) => {
    if (!contextId) return;
    try {
      const updated = await sourceService.setActive(contextId, item.id, !item.active);
      setSources((current) => current.map((candidate) => candidate.id === updated.id ? updated : candidate));
    } catch (requestError) {
      setError(getApiErrorMessage(requestError));
    }
  };

  const removeSource = async (item: IngestionSource) => {
    if (!contextId || !confirm(`Remove ${item.externalKey}?`)) return;
    try {
      await sourceService.remove(contextId, item.id);
      setSources((current) => current.filter((candidate) => candidate.id !== item.id));
    } catch (requestError) {
      setError(getApiErrorMessage(requestError));
    }
  };

  if (!context) return <MainLayout><div className="flex-1 grid place-items-center text-[#8E8E93]">Loading project...</div></MainLayout>;

  return (
    <MainLayout>
      <div className="flex-1 overflow-y-auto px-8 py-8">
        <div className="max-w-4xl mx-auto">
          <div className="mb-8"><p className="text-xs font-bold uppercase tracking-wider text-[#FF9500]">Integrations</p><h1 className="text-3xl font-bold text-[#1C1C1E] mt-2">Connect project sources</h1><p className="text-[#8E8E93] mt-2">Map GitHub, Jira, or Slack sources to {context.name}. Inactive sources are ignored.</p></div>
          <form onSubmit={addSource} className="bg-white border border-black/10 rounded-2xl p-6 shadow-sm mb-6">
            <div className="flex items-center gap-3 mb-5"><Github className="w-5 h-5 text-[#1C1C1E]" /><h2 className="font-bold">Add source</h2></div>
            <div className="grid grid-cols-1 md:grid-cols-[180px_1fr_auto] gap-3">
              <select value={source} onChange={(event) => setSource(event.target.value as IngestionSource['source'])} className="rounded-xl bg-[#F2F2F7] px-3 py-3 text-sm"><option value="github">GitHub</option><option value="jira">Jira</option><option value="slack">Slack</option></select>
              <input value={externalKey} onChange={(event) => setExternalKey(event.target.value)} placeholder={sourceLabels[source]} className="rounded-xl bg-[#F2F2F7] px-4 py-3 text-sm outline-none focus:ring-2 focus:ring-[#FF9500]" />
              <button type="submit" disabled={isSaving || !externalKey.trim()} className="rounded-xl bg-[#FF9500] text-white px-5 py-3 font-semibold disabled:opacity-50 flex items-center justify-center gap-2"><Plus className="w-4 h-4" />Add</button>
            </div>
            {source === 'github' && <p className="text-xs text-[#8E8E93] mt-3">Use the repository full name, for example owner/repository. Configure the deployed GitHub webhook and credentials on the server to receive merged pull requests and closed issues.</p>}
            {source === 'jira' && <p className="text-xs text-[#8E8E93] mt-3">Use the Jira project key, for example ENG. Configure the deployed Jira URL, email, and API token on the server; Kontext polls settled issues from this project.</p>}
          </form>
          {error && <p className="mb-4 rounded-xl bg-[#FF3B30]/10 px-4 py-3 text-sm text-[#FF3B30]">{error}</p>}
          <div className="bg-white border border-black/10 rounded-2xl overflow-hidden"><div className="px-6 py-4 border-b border-black/10 font-bold">Mapped sources</div>{isLoading ? <p className="p-6 text-sm text-[#8E8E93]">Loading sources...</p> : sources.length === 0 ? <p className="p-6 text-sm text-[#8E8E93]">No sources mapped yet.</p> : sources.map((item) => <div key={item.id} className="px-6 py-4 border-b last:border-0 border-black/5 flex items-center gap-4"><Link2 className="w-5 h-5 text-[#FF9500] shrink-0" /><div className="min-w-0 flex-1"><p className="font-semibold text-sm text-[#1C1C1E]">{item.externalKey}</p><p className="text-xs text-[#8E8E93] capitalize">{item.source}</p></div><button onClick={() => toggleSource(item)} className={`text-xs font-semibold px-3 py-2 rounded-lg ${item.active ? 'bg-[#34C759]/15 text-[#248A3D]' : 'bg-[#F2F2F7] text-[#8E8E93]'}`}>{item.active ? 'Active' : 'Inactive'}</button><button onClick={() => removeSource(item)} className="p-2 text-[#FF3B30] hover:bg-[#FF3B30]/10 rounded-lg" title="Remove source" aria-label="Remove source"><Trash2 className="w-4 h-4" /></button></div>)}</div>
        </div>
      </div>
    </MainLayout>
  );
}