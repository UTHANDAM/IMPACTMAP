import React, { useEffect, useState } from 'react';
import { ArrowRight, FileDiff, Zap } from 'lucide-react';
import { api } from '../api/client';
import type { DocumentRecord, DocumentVersion, VersionComparisonResult } from '../shared/types';

interface VersionComparisonViewProps {
  workspaceId: string;
  initialDocumentId?: string | null;
  onNavigateToImpacts: () => void;
  onWorkspaceMutated: () => Promise<void>;
  refreshTrigger: number;
}

export const VersionComparisonView: React.FC<VersionComparisonViewProps> = ({
  workspaceId,
  initialDocumentId,
  onNavigateToImpacts,
  onWorkspaceMutated,
  refreshTrigger,
}) => {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [versions, setVersions] = useState<DocumentVersion[]>([]);
  const [fromVerId, setFromVerId] = useState('');
  const [toVerId, setToVerId] = useState('');
  const [comparison, setComparison] = useState<VersionComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    api.listDocuments(workspaceId).then((res) => {
      setDocuments(res.documents);
      const preferred = initialDocumentId ? res.documents.find((d) => d.id === initialDocumentId) : undefined;
      const multiVer = preferred ?? res.documents.find((d) => d.currentVersionNumber > 1) ?? res.documents[0];
      if (multiVer) setSelectedDocId(multiVer.id);
    });
  }, [workspaceId, refreshTrigger, initialDocumentId]);

  useEffect(() => {
    if (!selectedDocId) return;
    api.listDocumentVersions(workspaceId, selectedDocId).then((res) => {
      setVersions(res.versions);
      if (res.versions.length >= 2) {
        setToVerId(res.versions[0].id);
        setFromVerId(res.versions[1].id);
      } else if (res.versions.length === 1) {
        setToVerId(res.versions[0].id);
        setFromVerId(res.versions[0].id);
      }
    });
  }, [workspaceId, selectedDocId]);

  useEffect(() => {
    if (!selectedDocId || !fromVerId || !toVerId) return;
    setLoading(true);
    api
      .compareVersions(workspaceId, selectedDocId, fromVerId, toVerId)
      .then((res) => setComparison(res))
      .finally(() => setLoading(false));
  }, [workspaceId, selectedDocId, fromVerId, toVerId]);

  const handleAnalyzeChange = async (changeId: string) => {
    setAnalyzingId(changeId);
    try {
      const res = await api.analyzeChangeImpact(workspaceId, changeId);
      setFeedback(`Impact analysis completed: generated ${res.findings.length} finding(s) for human review.`);
      await onWorkspaceMutated();
    } finally {
      setAnalyzingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#1F2632] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Version Comparison & Change Detection</h1>
        <p className="mt-1 text-sm text-[#8D96A5]">
          Deterministic line diffing, numeric unit delta detection, and semantic change classification across immutable document versions.
        </p>
      </div>

      {/* Document & Version Selectors */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-[#1F2632] bg-[#11141B] p-4 md:grid-cols-3">
        <div>
          <label htmlFor="cmp-doc" className="block text-xs font-medium text-[#8D96A5]">
            Document
          </label>
          <select
            id="cmp-doc"
            value={selectedDocId}
            onChange={(e) => setSelectedDocId(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 text-xs text-[#E6E9EF]"
          >
            {documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.title} ({d.currentVersionNumber} version{d.currentVersionNumber === 1 ? '' : 's'})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="cmp-from" className="block text-xs font-medium text-[#8D96A5]">
            Baseline Version (From)
          </label>
          <select
            id="cmp-from"
            value={fromVerId}
            onChange={(e) => setFromVerId(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 font-mono text-xs text-[#E6E9EF]"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.versionLabel} ({v.fileHash.slice(0, 8)})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="cmp-to" className="block text-xs font-medium text-[#8D96A5]">
            Target Version (To)
          </label>
          <select
            id="cmp-to"
            value={toVerId}
            onChange={(e) => setToVerId(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 font-mono text-xs text-[#E6E9EF]"
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.versionLabel} ({v.fileHash.slice(0, 8)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {feedback && (
        <div className="flex items-center justify-between rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={onNavigateToImpacts}
            className="inline-flex items-center gap-1 font-semibold text-amber-300 underline"
          >
            Open Impact Analysis <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {loading && <p className="text-sm text-[#8D96A5]">Computing deterministic version diff...</p>}

      {comparison && (
        <>
          {/* Summary Stats */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
              <div className="text-xs text-[#8D96A5]">Lines Added</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-emerald-400">
                +{comparison.addedCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
              <div className="text-xs text-[#8D96A5]">Lines Removed</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-red-400">
                -{comparison.removedCount}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
              <div className="text-xs text-[#8D96A5]">Numeric Deltas</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-amber-400">
                {comparison.numericDeltas.length}
              </div>
            </div>
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
              <div className="text-xs text-[#8D96A5]">Change Events</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#E6E9EF]">
                {comparison.changeEvents.length}
              </div>
            </div>
          </div>

          {/* Numeric Deltas & Detected Change Events */}
          {comparison.changeEvents.length > 0 && (
            <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5 space-y-3">
              <div className="flex items-center gap-2">
                <FileDiff className="h-4 w-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-[#E6E9EF]">
                  Detected Semantic & Numeric Changes ({comparison.changeEvents.length})
                </h2>
              </div>
              <div className="divide-y divide-[#1A202B]">
                {comparison.changeEvents.map((ce) => (
                  <div key={ce.id} className="flex flex-col gap-3 py-3.5 md:flex-row md:items-center md:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-amber-400">{ce.changeCategory.replace(/_/g, ' ')}</span>
                        <span className="text-[#697385]">·</span>
                        <span className="text-[#9BA3B2]">Severity: {ce.severity}</span>
                        <span className="text-[#697385]">·</span>
                        <span className="text-[#8D96A5]">Section: {ce.sectionTitle}</span>
                      </div>
                      <p className="text-sm text-[#E6E9EF]">{ce.semanticSummary}</p>
                      {ce.oldText && (
                        <div className="font-mono text-xs text-red-300/90">- {ce.oldText}</div>
                      )}
                      {ce.newText && (
                        <div className="font-mono text-xs text-emerald-300/90">+ {ce.newText}</div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={analyzingId === ce.id}
                      onClick={() => handleAnalyzeChange(ce.id)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3.5 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Zap className="h-3.5 w-3.5" />
                      {analyzingId === ce.id ? 'Analyzing...' : 'Run Impact Analysis'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Line-by-line Unified Diff */}
          <section className="rounded-lg border border-[#1F2632] bg-[#0B0D10] overflow-hidden">
            <div className="border-b border-[#1F2632] bg-[#11141B] px-4 py-2.5 text-xs font-semibold text-[#9BA3B2]">
              Unified Deterministic Line Diff ({comparison.fromVersion.versionLabel} → {comparison.toVersion.versionLabel})
            </div>
            <div className="max-h-[420px] overflow-y-auto font-mono text-xs">
              {comparison.lines.map((line, i) => (
                <div
                  key={i}
                  className={`flex gap-3 px-4 py-1 ${
                    line.type === 'added'
                      ? 'bg-emerald-950/35 text-emerald-200'
                      : line.type === 'removed'
                        ? 'bg-red-950/35 text-red-200'
                        : 'text-[#8D96A5]'
                  }`}
                >
                  <span className="w-8 shrink-0 text-right tabular-nums text-[#5A6373]">
                    {line.lineNumberOld ?? ''}
                  </span>
                  <span className="w-8 shrink-0 text-right tabular-nums text-[#5A6373]">
                    {line.lineNumberNew ?? ''}
                  </span>
                  <span className="w-3 shrink-0 select-none">
                    {line.type === 'added' ? '+' : line.type === 'removed' ? '-' : ' '}
                  </span>
                  <span className="whitespace-pre-wrap break-words flex-1">{line.text || ' '}</span>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
};
