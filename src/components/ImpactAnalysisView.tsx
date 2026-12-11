import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, Search, ShieldAlert, XCircle, Zap } from 'lucide-react';
import { api } from '../api/client';
import type { ChangeEvent, ImpactFinding } from '../shared/types';

interface ImpactAnalysisViewProps {
  workspaceId: string;
  onOpenClaimEvidence: (claimId: string) => void;
  onWorkspaceMutated: () => Promise<void>;
  refreshTrigger: number;
}

export const ImpactAnalysisView: React.FC<ImpactAnalysisViewProps> = ({
  workspaceId,
  onOpenClaimEvidence,
  onWorkspaceMutated,
  refreshTrigger,
}) => {
  const [findings, setFindings] = useState<ImpactFinding[]>([]);
  const [changes, setChanges] = useState<ChangeEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [classFilter, setClassFilter] = useState('all');
  const [runningAll, setRunningAll] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [fRes, cRes] = await Promise.all([api.listImpacts(workspaceId), api.listChanges(workspaceId)]);
      setFindings(fRes.findings);
      setChanges(cRes.changes);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [workspaceId, refreshTrigger]);

  const filtered = useMemo(() => {
    return findings.filter((f) => classFilter === 'all' || f.classification === classFilter);
  }, [findings, classFilter]);

  const handleRunAllChanges = async () => {
    setRunningAll(true);
    try {
      for (const ch of changes) {
        await api.analyzeChangeImpact(workspaceId, ch.id);
      }
      await loadData();
      await onWorkspaceMutated();
    } finally {
      setRunningAll(false);
    }
  };

  const handleReview = async (findingId: string, action: 'confirm' | 'reject' | 'investigate') => {
    await api.submitReview(workspaceId, {
      targetType: 'impact_finding',
      targetId: findingId,
      action,
      comment: `Decision recorded in Impact Analysis (${action})`,
    });
    await loadData();
    await onWorkspaceMutated();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Change Impact Analysis</h1>
          <p className="mt-1 text-sm text-[#8D96A5]">
            Distinguishes verified conflicts from potential downstream impacts across connected claims, architecture constraints, APIs, and test obligations.
          </p>
        </div>

        {changes.length > 0 && (
          <button
            type="button"
            disabled={runningAll}
            onClick={handleRunAllChanges}
            className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Zap className="h-3.5 w-3.5" />
            {runningAll ? 'Analyzing All Changes...' : `Re-Analyze ${changes.length} Change Event(s)`}
          </button>
        )}
      </div>

      {/* Classification Filter */}
      <div className="flex flex-wrap items-center gap-2">
        {[
          { key: 'all', label: `All Findings (${findings.length})` },
          { key: 'confirmed_conflict', label: 'Confirmed Conflicts' },
          { key: 'missing_validation', label: 'Missing Validations' },
          { key: 'outdated_reference', label: 'Outdated References' },
          { key: 'potential_impact', label: 'Potential Impacts' },
          { key: 'insufficient_evidence', label: 'Insufficient Evidence' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setClassFilter(tab.key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              classFilter === tab.key
                ? 'bg-amber-500 text-[#090B0E]'
                : 'border border-[#262E3D] bg-[#11141B] text-[#CBD2DE] hover:bg-[#191F2B]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-[#8D96A5]">Loading impact findings...</p>
      ) : filtered.length === 0 ? (
        <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-10 text-center space-y-2">
          <ShieldAlert className="mx-auto h-6 w-6 text-[#697385]" />
          <p className="text-sm text-[#E6E9EF]">No impact findings found for the current filter.</p>
          <p className="text-xs text-[#8D96A5]">
            Upload a revised document version (or simulate PRD v2 from Overview) and run impact analysis to inspect downstream effects.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((f) => {
            const isConflict = f.classification === 'confirmed_conflict';
            const isWarning = f.classification === 'missing_validation' || f.classification === 'outdated_reference';
            return (
              <article
                key={f.id}
                className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5 space-y-4"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          isConflict ? 'text-red-400' : isWarning ? 'text-amber-400' : 'text-[#CBD2DE]'
                        }`}
                      >
                        {f.classification.replace(/_/g, ' ').toUpperCase()}
                      </span>
                      <span className="text-[#697385]">·</span>
                      <span className="font-mono tabular-nums text-[#8D96A5]">
                        Confidence {(f.confidence * 100).toFixed(0)}%
                      </span>
                      <span className="text-[#697385]">·</span>
                      <span className="text-[#9BA3B2]">Review: {f.reviewStatus}</span>
                    </div>
                    <h2 className="text-base font-semibold text-[#E6E9EF]">{f.title}</h2>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {f.affectedClaimId && (
                      <button
                        type="button"
                        onClick={() => onOpenClaimEvidence(f.affectedClaimId!)}
                        className="inline-flex items-center gap-1 rounded border border-[#262E3D] bg-[#171B24] px-2.5 py-1.5 text-xs text-[#E6E9EF] hover:bg-[#1E2430]"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Evidence
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleReview(f.id, 'confirm')}
                      className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-300 hover:bg-emerald-500/20"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(f.id, 'investigate')}
                      className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-300 hover:bg-amber-500/20"
                    >
                      <Search className="h-3.5 w-3.5" />
                      Investigate
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReview(f.id, 'reject')}
                      className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-xs text-red-300 hover:bg-red-500/20"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                </div>

                <p className="text-sm text-[#CBD2DE] leading-relaxed">{f.description}</p>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
                  <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3 space-y-1">
                    <div className="font-semibold text-[#9BA3B2]">Triggering Change</div>
                    <div className="font-mono text-[#E6E9EF]">{f.triggeringChangeText}</div>
                  </div>
                  <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3 space-y-1">
                    <div className="font-semibold text-[#9BA3B2]">Knowledge Graph Traversal Path</div>
                    <div className="font-mono text-amber-200/90 break-words">
                      {f.relationshipPath.join(' ')}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 text-xs">
                  <div className="space-y-1">
                    <div className="font-semibold text-[#8D96A5]">Reason Flagged & Uncertainty</div>
                    <p className="text-[#A3ACBA]">{f.reasonForFlagging}</p>
                    <p className="text-[#7D8798] italic">{f.uncertaintyNote}</p>
                  </div>
                  <div className="space-y-1">
                    <div className="font-semibold text-[#8D96A5]">Recommended Human Verification Action</div>
                    <p className="text-amber-300">{f.recommendedAction}</p>
                    {f.supportingEvidenceText && (
                      <p className="font-mono text-[#8D96A5] pt-1">
                        Evidence ({f.supportingEvidenceLocation}): "{f.supportingEvidenceText}"
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
