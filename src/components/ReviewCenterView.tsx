import React, { useEffect, useState } from 'react';
import { CheckCircle2, Edit3, Search, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '../api/client';
import type { ChangeEvent, Claim, ImpactFinding, Relationship, Review } from '../shared/types';

interface ReviewCenterViewProps {
  workspaceId: string;
  onWorkspaceMutated: () => Promise<void>;
  refreshTrigger: number;
}

type ReviewTab = 'findings' | 'claims' | 'relationships' | 'changes' | 'history';

export const ReviewCenterView: React.FC<ReviewCenterViewProps> = ({
  workspaceId,
  onWorkspaceMutated,
  refreshTrigger,
}) => {
  const [tab, setTab] = useState<ReviewTab>('findings');
  const [claims, setClaims] = useState<Claim[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [changes, setChanges] = useState<ChangeEvent[]>([]);
  const [findings, setFindings] = useState<ImpactFinding[]>([]);
  const [history, setHistory] = useState<Review[]>([]);
  const [loading, setLoading] = useState(true);
  const [commentById, setCommentById] = useState<Record<string, string>>({});
  const [editingClaimId, setEditingClaimId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');

  const loadQueue = async () => {
    setLoading(true);
    try {
      const res = await api.getReviewQueue(workspaceId);
      setClaims(res.claims);
      setRelationships(res.relationships);
      setChanges(res.changes);
      setFindings(res.findings);
      setHistory(res.history);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadQueue();
  }, [workspaceId, refreshTrigger]);

  const act = async (
    targetType: Review['targetType'],
    targetId: string,
    action: Review['action'],
    editedText?: string
  ) => {
    await api.submitReview(workspaceId, {
      targetType,
      targetId,
      action,
      comment: commentById[targetId] || '',
      editedText,
    });
    setEditingClaimId(null);
    await loadQueue();
    await onWorkspaceMutated();
  };

  const renderActionButtons = (targetType: Review['targetType'], targetId: string, allowEdit = false, currentText = '') => (
    <div className="mt-3 space-y-2">
      <input
        type="text"
        aria-label={`Review comment for ${targetId}`}
        value={commentById[targetId] || ''}
        onChange={(e) => setCommentById((prev) => ({ ...prev, [targetId]: e.target.value }))}
        placeholder="Optional reviewer note or rationale..."
        className="w-full rounded border border-[#262E3D] bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#E6E9EF] placeholder-[#5A6373]"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => act(targetType, targetId, 'confirm')}
          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
        >
          <CheckCircle2 className="h-3.5 w-3.5" />
          Confirm
        </button>
        <button
          type="button"
          onClick={() => act(targetType, targetId, 'needs_verification')}
          className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-500/20"
        >
          <ShieldAlert className="h-3.5 w-3.5" />
          Needs Verification
        </button>
        <button
          type="button"
          onClick={() => act(targetType, targetId, 'investigate')}
          className="inline-flex items-center gap-1 rounded border border-[#262E3D] bg-[#171B24] px-2.5 py-1 text-xs text-[#CBD2DE] hover:bg-[#1E2430]"
        >
          <Search className="h-3.5 w-3.5" />
          Investigate
        </button>
        <button
          type="button"
          onClick={() => act(targetType, targetId, 'reject')}
          className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs text-red-300 hover:bg-red-500/20"
        >
          <XCircle className="h-3.5 w-3.5" />
          Reject
        </button>
        {allowEdit && (
          <button
            type="button"
            onClick={() => {
              setEditingClaimId(targetId);
              setEditingText(currentText);
            }}
            className="inline-flex items-center gap-1 rounded border border-[#262E3D] bg-[#171B24] px-2.5 py-1 text-xs text-[#E6E9EF]"
          >
            <Edit3 className="h-3.5 w-3.5" />
            Edit
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="border-b border-[#1F2632] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Human Review Center</h1>
        <p className="mt-1 text-sm text-[#8D96A5]">
          Audit and confirm AI-extracted claims, inferred graph relationships, change events, and impact findings. All decisions persist with reviewer attribution.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'findings', label: `Impact Findings (${findings.length})` },
          { key: 'claims', label: `Claims (${claims.length})` },
          { key: 'relationships', label: `Relationships (${relationships.length})` },
          { key: 'changes', label: `Change Events (${changes.length})` },
          { key: 'history', label: `Decision Log (${history.length})` },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key as ReviewTab)}
            className={`rounded-md px-3.5 py-2 text-xs font-medium whitespace-nowrap ${
              tab === t.key
                ? 'bg-amber-500 text-[#090B0E]'
                : 'border border-[#262E3D] bg-[#11141B] text-[#CBD2DE] hover:bg-[#191F2B]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-[#8D96A5]">Loading review items...</p>
      ) : (
        <div className="space-y-3">
          {tab === 'findings' &&
            (findings.length === 0 ? (
              <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-8 text-center text-sm text-[#8D96A5]">
                No impact findings to review yet.
              </div>
            ) : (
              findings.map((f) => (
                <div key={f.id} className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
                  <div className="flex items-center justify-between text-xs text-[#8D96A5]">
                    <span className="font-semibold text-amber-400">{f.classification.replace(/_/g, ' ')}</span>
                    <span>Status: {f.reviewStatus}</span>
                  </div>
                  <h3 className="mt-1 text-sm font-semibold text-[#E6E9EF]">{f.title}</h3>
                  <p className="mt-1 text-xs text-[#A3ACBA]">{f.description}</p>
                  {renderActionButtons('impact_finding', f.id)}
                </div>
              ))
            ))}

          {tab === 'claims' &&
            claims.map((c) => (
              <div key={c.id} className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
                <div className="flex items-center justify-between text-xs text-[#8D96A5]">
                  <span className="font-mono font-semibold text-amber-400">
                    {c.claimCode} · {c.documentTitle}
                  </span>
                  <span>Status: {c.verificationStatus}</span>
                </div>
                {editingClaimId === c.id ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      rows={2}
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      className="w-full rounded border border-[#262E3D] bg-[#0B0D10] p-2 text-xs text-[#E6E9EF]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => act('claim', c.id, 'edit', editingText)}
                        className="rounded bg-amber-500 px-3 py-1 text-xs font-semibold text-[#090B0E]"
                      >
                        Save Edit & Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingClaimId(null)}
                        className="rounded border border-[#262E3D] px-3 py-1 text-xs text-[#CBD2DE]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-sm text-[#E6E9EF]">{c.claimText}</p>
                )}
                {renderActionButtons('claim', c.id, true, c.claimText)}
              </div>
            ))}

          {tab === 'relationships' &&
            relationships.map((r) => (
              <div key={r.id} className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
                <div className="flex items-center justify-between text-xs text-[#8D96A5]">
                  <span className="font-mono text-amber-400">
                    {r.sourceClaimCode} —[{r.relationshipType}]→ {r.targetClaimCode}
                  </span>
                  <span>
                    {r.origin.replace(/_/g, ' ')} · {r.verificationStatus}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#CBD2DE]">{r.provenanceNote}</p>
                {renderActionButtons('relationship', r.id)}
              </div>
            ))}

          {tab === 'changes' &&
            (changes.length === 0 ? (
              <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-8 text-center text-sm text-[#8D96A5]">
                No version change events recorded yet.
              </div>
            ) : (
              changes.map((ch) => (
                <div key={ch.id} className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4">
                  <div className="flex items-center justify-between text-xs text-[#8D96A5]">
                    <span>
                      {ch.documentTitle} · v{ch.fromVersionNumber} → v{ch.toVersionNumber}
                    </span>
                    <span>
                      {ch.changeCategory.replace(/_/g, ' ')} · {ch.verificationStatus}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[#E6E9EF]">{ch.semanticSummary}</p>
                  {renderActionButtons('change_event', ch.id)}
                </div>
              ))
            ))}

          {tab === 'history' && (
            <div className="overflow-x-auto rounded-lg border border-[#1F2632] bg-[#11141B]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1F2632] bg-[#0D1016] text-[#8D96A5]">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3">Decision</th>
                    <th className="px-4 py-3">Reviewer</th>
                    <th className="px-4 py-3">Comment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A202B]">
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-[#8D96A5]">
                        No review decisions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    history.map((h) => (
                      <tr key={h.id}>
                        <td className="px-4 py-3 font-mono tabular-nums text-[#8D96A5]">
                          {new Date(h.createdAt).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 font-mono text-[#CBD2DE]">
                          {h.targetType}:{h.targetId}
                        </td>
                        <td className="px-4 py-3 font-semibold text-amber-400">{h.action}</td>
                        <td className="px-4 py-3 text-[#CBD2DE]">{h.reviewerName}</td>
                        <td className="px-4 py-3 text-[#A3ACBA]">{h.comment || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
