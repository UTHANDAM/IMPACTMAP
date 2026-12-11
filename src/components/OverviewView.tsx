import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, FileDiff, GitBranch, Layers, ShieldAlert } from 'lucide-react';
import { api, type OverviewResponse } from '../api/client';

export type NavSection =
  | 'overview'
  | 'workspaces'
  | 'documents'
  | 'claims'
  | 'graph'
  | 'compare'
  | 'impacts'
  | 'chat'
  | 'reviews'
  | 'reports'
  | 'settings';

interface OverviewViewProps {
  data: OverviewResponse | null;
  loading: boolean;
  onNavigate: (section: NavSection) => void;
  onRefresh: () => Promise<void>;
  onOpenClaimEvidence: (claimId: string) => void;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  data,
  loading,
  onNavigate,
  onRefresh,
  onOpenClaimEvidence,
}) => {
  const [runningDemoV2, setRunningDemoV2] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-[#1F2632] bg-[#11141B]" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-8 text-center">
        <p className="text-sm text-[#8D96A5]">Unable to load workspace intelligence overview.</p>
      </div>
    );
  }

  const { globalCounts, activeWorkspace, activeStats, recentChanges, recentFindings, recentReviews, providerStatus } = data;
  const isSampleWithoutV2 = Boolean(activeWorkspace?.isSample && activeStats && activeStats.changeEventCount === 0);

  const handleRunDemoV2 = async () => {
    if (!activeWorkspace) return;
    setRunningDemoV2(true);
    setErrorMessage(null);
    try {
      const res = await api.triggerDemoPrdV2(activeWorkspace.id);
      if (res.duplicateDetected) {
        setBannerMessage('PRD v2.0 is already ingested in this workspace.');
      } else {
        setBannerMessage(
          `Ingested Product Requirements Document v2.0: detected ${res.changesDetected.length} change events and generated ${res.impactFindingsGenerated} downstream impact findings.`
        );
      }
      await onRefresh();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to run PRD v2 revision');
    } finally {
      setRunningDemoV2(false);
    }
  };

  const kpis = [
    { label: 'Total Workspaces', value: globalCounts.totalWorkspaces, sub: 'Isolated spaces' },
    { label: 'Total Documents', value: globalCounts.totalDocuments, sub: `${activeStats?.documentCount ?? 0} in active` },
    { label: 'Document Versions', value: globalCounts.totalVersions, sub: 'Immutable history' },
    { label: 'Extracted Claims', value: globalCounts.totalClaims, sub: `${activeStats?.claimCount ?? 0} active` },
    { label: 'Verified Claims', value: globalCounts.verifiedClaims, sub: 'Human confirmed' },
    { label: 'Graph Relationships', value: globalCounts.totalRelationships, sub: 'Traceable links' },
    { label: 'Detected Changes', value: globalCounts.totalChanges, sub: `${activeStats?.changeEventCount ?? 0} in active` },
    { label: 'Potential Impacts', value: globalCounts.potentialImpacts, sub: 'Needs verification' },
    { label: 'Confirmed Conflicts', value: globalCounts.confirmedConflicts, sub: 'Direct mismatches' },
    { label: 'Pending Reviews', value: globalCounts.pendingReviews, sub: 'Awaiting triage' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[#1F2632] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">
            Knowledge Intelligence Overview
          </h1>
          <p className="mt-1 text-sm text-[#8D96A5]">
            {activeWorkspace
              ? `Active workspace: ${activeWorkspace.name} · ${activeWorkspace.isSample ? 'Sample Engineering Dataset' : 'User Workspace'} · AI Provider: ${providerStatus.activeProvider}`
              : 'Create or select a workspace to begin analyzing documents.'}
          </p>
        </div>

        <div className="flex flex-wrap md:flex-nowrap items-center gap-2.5 shrink-0">
          {isSampleWithoutV2 && (
            <button
              type="button"
              onClick={handleRunDemoV2}
              disabled={runningDemoV2}
              className="inline-flex items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <FileDiff className="h-3.5 w-3.5" />
              {runningDemoV2 ? 'Processing PRD v2.0...' : 'Simulate PRD v2 Revision (100 → 1,000 Users)'}
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="inline-flex items-center gap-2 rounded-md border border-[#262E3D] bg-[#171B24] px-4 py-2 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430] whitespace-nowrap shrink-0"
          >
            Manage Documents
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {bannerMessage && (
        <div className="flex items-center justify-between gap-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          <span>{bannerMessage}</span>
          <button
            type="button"
            onClick={() => onNavigate('impacts')}
            className="text-xs font-semibold text-amber-300 underline hover:text-amber-200 whitespace-nowrap"
          >
            Inspect Impact Findings
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="rounded-lg border border-red-900/60 bg-red-950/30 px-4 py-3 text-sm text-red-300">
          {errorMessage}
        </div>
      )}

      {/* Database-backed KPI Grid */}
      <section aria-label="Database Metrics">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {kpis.map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-lg border border-[#1F2632] bg-[#11141B] p-4"
            >
              <div className="text-xs font-medium text-[#8D96A5]">{kpi.label}</div>
              <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-[#E6E9EF]">
                {kpi.value}
              </div>
              <div className="mt-1 text-xs text-[#697385]">{kpi.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Main Workspace Intelligence Panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Impact Findings */}
        <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5">
          <div className="flex items-center justify-between border-b border-[#1F2632] pb-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-[#E6E9EF]">Impact Findings</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('impacts')}
              className="text-xs font-medium text-amber-400 hover:text-amber-300"
            >
              View All
            </button>
          </div>

          {recentFindings.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-[#8D96A5]">
                No impact findings generated yet in this workspace.
              </p>
              <p className="mt-1 text-xs text-[#697385]">
                Upload a revised document version or simulate the PRD v2 revision above to trace downstream impacts.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#1A202B]">
              {recentFindings.map((f) => (
                <div key={f.id} className="py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-medium ${
                        f.classification === 'confirmed_conflict'
                          ? 'text-red-400'
                          : f.classification === 'missing_validation' || f.classification === 'outdated_reference'
                            ? 'text-amber-400'
                            : 'text-[#CBD2DE]'
                      }`}
                    >
                      {f.classification.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono tabular-nums text-[#8D96A5]">
                      Review: {f.reviewStatus}
                    </span>
                  </div>
                  <div className="text-sm font-medium text-[#E6E9EF]">{f.title}</div>
                  <p className="text-xs text-[#8D96A5] line-clamp-2">{f.description}</p>
                  {f.affectedClaimId && (
                    <button
                      type="button"
                      onClick={() => onOpenClaimEvidence(f.affectedClaimId!)}
                      className="text-xs text-amber-400 hover:text-amber-300"
                    >
                      Inspect Evidence ({f.affectedClaimCode})
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Recent Document Changes */}
        <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5">
          <div className="flex items-center justify-between border-b border-[#1F2632] pb-3">
            <div className="flex items-center gap-2">
              <FileDiff className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-[#E6E9EF]">Recent Document Changes</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('compare')}
              className="text-xs font-medium text-amber-400 hover:text-amber-300"
            >
              Compare Versions
            </button>
          </div>

          {recentChanges.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-[#8D96A5]">
                All documents in this workspace are at their initial baseline version.
              </p>
              <p className="mt-1 text-xs text-[#697385]">
                Upload a revised version to run deterministic text and numeric change detection.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#1A202B]">
              {recentChanges.map((ch) => (
                <div key={ch.id} className="py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#8D96A5]">
                    <span>
                      {ch.documentTitle} · v{ch.fromVersionNumber} → v{ch.toVersionNumber}
                    </span>
                    <span className="font-medium text-amber-400">
                      {ch.changeCategory.replace(/_/g, ' ')} · {ch.severity}
                    </span>
                  </div>
                  <p className="text-sm text-[#E6E9EF]">{ch.semanticSummary}</p>
                  {ch.numericDelta && (
                    <div className="font-mono text-xs text-[#A3ACBA]">
                      Delta: {ch.numericDelta.beforeRaw} → {ch.numericDelta.afterRaw}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Row: Workspace Graph Overview & Recent Human Reviews */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5">
          <div className="flex items-center justify-between border-b border-[#1F2632] pb-3">
            <div className="flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-[#E6E9EF]">Active Workspace Architecture</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('graph')}
              className="text-xs font-medium text-amber-400 hover:text-amber-300"
            >
              Open Graph
            </button>
          </div>
          {activeStats ? (
            <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-[#8D96A5]">Indexed Chunks</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6E9EF]">
                  {activeStats.chunkCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#8D96A5]">Claim Verification Rate</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6E9EF]">
                  {activeStats.claimCount > 0
                    ? `${Math.round((activeStats.verifiedClaimCount / activeStats.claimCount) * 100)}%`
                    : '0%'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#8D96A5]">Knowledge Edges</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6E9EF]">
                  {activeStats.relationshipCount}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-[#8D96A5]">Pending Triage Items</dt>
                <dd className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-400">
                  {activeStats.pendingReviewCount}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="py-6 text-sm text-[#8D96A5]">No active workspace selected.</p>
          )}
        </section>

        <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5">
          <div className="flex items-center justify-between border-b border-[#1F2632] pb-3">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-[#E6E9EF]">Recent Human Review Activity</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reviews')}
              className="text-xs font-medium text-amber-400 hover:text-amber-300"
            >
              Review Center
            </button>
          </div>
          {recentReviews.length === 0 ? (
            <div className="py-8 text-center">
              <Layers className="mx-auto h-5 w-5 text-[#697385]" />
              <p className="mt-2 text-sm text-[#8D96A5]">No review decisions logged yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-[#1A202B]">
              {recentReviews.slice(0, 5).map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                  <div className="min-w-0">
                    <span className="font-medium text-[#E6E9EF]">{r.action}</span>
                    <span className="mx-1.5 text-[#697385]">·</span>
                    <span className="font-mono text-[#8D96A5]">{r.targetType}</span>
                    {r.comment && <p className="truncate text-[#8D96A5] mt-0.5">{r.comment}</p>}
                  </div>
                  <span className="font-mono tabular-nums text-[#697385] shrink-0">
                    {new Date(r.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
