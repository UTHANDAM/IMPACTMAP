import React, { useEffect, useState } from 'react';
import { CheckCircle2, FileText, ShieldAlert, X, XCircle } from 'lucide-react';
import { api } from '../api/client';
import type { Claim, Evidence } from '../shared/types';

export type EvidenceTarget =
  | { kind: 'claim'; claimId: string }
  | { kind: 'chunk'; chunkId: string };

interface EvidenceDrawerProps {
  workspaceId: string;
  target: EvidenceTarget | null;
  onClose: () => void;
  onReviewed?: () => void;
}

export const EvidenceDrawer: React.FC<EvidenceDrawerProps> = ({
  workspaceId,
  target,
  onClose,
  onReviewed,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [claimData, setClaimData] = useState<{
    claim: Claim;
    evidence: Evidence[];
    surroundingText: string;
  } | null>(null);
  const [chunkData, setChunkData] = useState<{
    chunkId: string;
    documentTitle: string;
    versionNumber: number;
    pageNumber: number;
    sectionTitle: string;
    content: string;
    documentExcerpt: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!target) {
      setClaimData(null);
      setChunkData(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);

    if (target.kind === 'claim') {
      api
        .getClaimEvidence(workspaceId, target.claimId)
        .then((res) => {
          if (!cancelled) {
            setClaimData(res);
            setChunkData(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load evidence');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    } else {
      api
        .getChunkContext(workspaceId, target.chunkId)
        .then((res) => {
          if (!cancelled) {
            setChunkData(res);
            setClaimData(null);
          }
        })
        .catch((err) => {
          if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load passage');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }

    return () => {
      cancelled = true;
    };
  }, [workspaceId, target]);

  if (!target) return null;

  const handleReview = async (action: 'confirm' | 'reject' | 'needs_verification') => {
    if (!claimData) return;
    setSubmitting(true);
    try {
      await api.submitReview(workspaceId, {
        targetType: 'claim',
        targetId: claimData.claim.id,
        action,
        comment: `Reviewed via Evidence Inspector (${action})`,
      });
      const refreshed = await api.getClaimEvidence(workspaceId, claimData.claim.id);
      setClaimData(refreshed);
      onReviewed?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record review');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70" role="dialog" aria-modal="true" aria-label="Evidence Provenance Inspector">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-[#222936] bg-[#0F1218]">
        <div className="flex items-center justify-between border-b border-[#1F2632] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileText className="h-4 w-4 text-amber-400" />
            <h2 className="text-base font-semibold text-[#E6E9EF]">Evidence & Provenance Inspector</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close evidence inspector"
            className="rounded p-1.5 text-[#8D96A5] hover:bg-[#191F2B] hover:text-[#E6E9EF]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading && <p className="text-sm text-[#8D96A5]">Loading provenance record...</p>}
          {error && (
            <div className="rounded-md border border-red-900/60 bg-red-950/30 p-3 text-sm text-red-300">
              {error}
            </div>
          )}

          {claimData && (
            <>
              <div className="space-y-2 border-b border-[#1F2632] pb-5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9BA3B2]">
                  <span className="font-mono font-semibold text-amber-400">{claimData.claim.claimCode}</span>
                  <span aria-hidden="true">·</span>
                  <span>{claimData.claim.claimType.replace(/_/g, ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span>Extraction: {claimData.claim.extractionMethod.replace(/_/g, ' ')}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Confidence {(claimData.claim.confidence * 100).toFixed(0)}%
                  </span>
                </div>
                <p className="text-base font-medium leading-relaxed text-[#E6E9EF]">
                  {claimData.claim.claimText}
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#8D96A5]">
                  <span>Source: {claimData.claim.documentTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">v{claimData.claim.versionNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>Page {claimData.claim.pageNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>Section: {claimData.claim.sectionTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#CBD2DE]">
                    Status: {claimData.claim.verificationStatus.replace(/_/g, ' ')}
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-[#9BA3B2]">
                  Exact Verbatim Supporting Quotation
                </h3>
                <blockquote className="rounded-md border border-[#262E3D] bg-[#141821] p-4 font-mono text-xs leading-relaxed text-amber-100/90">
                  "{claimData.claim.supportingQuotation}"
                </blockquote>
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-[#9BA3B2]">
                  Stored Evidence Records ({claimData.evidence.length})
                </h3>
                {claimData.evidence.length === 0 ? (
                  <p className="text-sm text-[#8D96A5]">
                    Insufficient evidence: no stored passage linked to this claim.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {claimData.evidence.map((ev) => (
                      <div key={ev.id} className="rounded-md border border-[#1F2632] bg-[#11141B] p-3.5 text-xs">
                        <div className="mb-1.5 flex items-center justify-between text-[#8D96A5]">
                          <span>
                            {ev.documentTitle} · v{ev.versionNumber} · Page {ev.pageNumber} · {ev.sectionTitle}
                          </span>
                          <span className="font-medium text-[#E6E9EF]">
                            {ev.evidenceStatus.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <p className="text-[#CBD2DE] leading-relaxed">{ev.exactText}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold tracking-wide text-[#9BA3B2]">
                  Original Document Context
                </h3>
                <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-[#1F2632] bg-[#0B0D10] p-4 font-mono text-xs leading-relaxed text-[#A3ACBA]">
                  {claimData.surroundingText}
                </pre>
              </div>

              <div className="border-t border-[#1F2632] pt-4">
                <p className="mb-3 text-xs text-[#8D96A5]">Human Verification Decision</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReview('confirm')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600/20 border border-emerald-500/40 px-3.5 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-600/30 disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Confirm Evidence
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReview('needs_verification')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-amber-500/15 border border-amber-500/40 px-3.5 py-2 text-xs font-medium text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Needs Verification
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => handleReview('reject')}
                    className="inline-flex items-center gap-1.5 rounded-md bg-red-500/15 border border-red-500/40 px-3.5 py-2 text-xs font-medium text-red-300 hover:bg-red-500/25 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reject Claim
                  </button>
                </div>
              </div>
            </>
          )}

          {chunkData && (
            <>
              <div className="space-y-1.5 border-b border-[#1F2632] pb-4">
                <div className="text-xs text-amber-400 font-medium">Cited Passage Context</div>
                <h3 className="text-base font-semibold text-[#E6E9EF]">{chunkData.documentTitle}</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#8D96A5]">
                  <span className="font-mono">v{chunkData.versionNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>Page {chunkData.pageNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>Section: {chunkData.sectionTitle}</span>
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#9BA3B2]">Matched Chunk</h4>
                <div className="rounded-md border border-amber-500/30 bg-[#141821] p-4 font-mono text-xs leading-relaxed text-[#E6E9EF] whitespace-pre-wrap">
                  {chunkData.content}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#9BA3B2]">Document Excerpt</h4>
                <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-[#1F2632] bg-[#0B0D10] p-4 font-mono text-xs leading-relaxed text-[#A3ACBA]">
                  {chunkData.documentExcerpt}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
