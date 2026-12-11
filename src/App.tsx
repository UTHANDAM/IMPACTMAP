import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckSquare,
  FileDiff,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  GitBranch,
  LayoutDashboard,
  Menu,
  MessageSquare,
  Settings,
  ShieldAlert,
  X,
} from 'lucide-react';
import { api, type OverviewResponse } from './api/client';
import { AIChatView } from './components/AIChatView';
import { ClaimsExplorerView } from './components/ClaimsExplorerView';
import { DocumentsView } from './components/DocumentsView';
import { EvidenceDrawer, type EvidenceTarget } from './components/EvidenceDrawer';
import { ImpactAnalysisView } from './components/ImpactAnalysisView';
import { KnowledgeGraphView } from './components/KnowledgeGraphView';
import { OverviewView, type NavSection } from './components/OverviewView';
import { ReportsView } from './components/ReportsView';
import { ReviewCenterView } from './components/ReviewCenterView';
import { SettingsView } from './components/SettingsView';
import { VersionComparisonView } from './components/VersionComparisonView';
import { WorkspacesView } from './components/WorkspacesView';
import type { Workspace, WorkspaceRealtimeEvent, WorkspaceStats } from './shared/types';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'workspaces', label: 'Workspaces', icon: FolderKanban },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'claims', label: 'Claims Explorer', icon: Activity },
  { id: 'graph', label: 'Knowledge Graph', icon: GitBranch },
  { id: 'compare', label: 'Version Comparison', icon: FileDiff },
  { id: 'impacts', label: 'Impact Analysis', icon: ShieldAlert },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'reviews', label: 'Review Center', icon: CheckSquare },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSection>('overview');
  const [workspaces, setWorkspaces] = useState<Array<Workspace & { stats: WorkspaceStats }>>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [evidenceTarget, setEvidenceTarget] = useState<EvidenceTarget | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [compareDocId, setCompareDocId] = useState<string | null>(null);
  const [livePipelineEvents, setLivePipelineEvents] = useState<WorkspaceRealtimeEvent[]>([]);
  const [realtimeNotice, setRealtimeNotice] = useState<string | null>(null);

  const refreshWorkspaceSilently = useCallback(async (targetId: string) => {
    try {
      const [wsRes, ov] = await Promise.all([api.listWorkspaces(), api.getOverview(targetId)]);
      setWorkspaces(wsRes.workspaces);
      setOverview(ov);
      setRefreshTrigger((n) => n + 1);
    } catch {
      // Ignore transient background refresh errors
    }
  }, []);

  const loadGlobalState = useCallback(async (preferredWsId?: string) => {
    setLoading(true);
    try {
      const wsRes = await api.listWorkspaces();
      setWorkspaces(wsRes.workspaces);
      const targetId =
        (preferredWsId && wsRes.workspaces.some((w) => w.id === preferredWsId) ? preferredWsId : null) ??
        (activeWorkspaceId && wsRes.workspaces.some((w) => w.id === activeWorkspaceId) ? activeWorkspaceId : null) ??
        wsRes.workspaces[0]?.id ??
        '';
      setActiveWorkspaceId(targetId);
      const ov = await api.getOverview(targetId || undefined);
      setOverview(ov);
      setRefreshTrigger((n) => n + 1);
    } finally {
      setLoading(false);
    }
  }, [activeWorkspaceId]);

  useEffect(() => {
    loadGlobalState();
  }, []);

  // Real-time workspace SSE subscription
  useEffect(() => {
    if (!activeWorkspaceId) return;
    setLivePipelineEvents([]);

    const source = new EventSource(`/api/workspaces/${encodeURIComponent(activeWorkspaceId)}/events`);
    let noticeTimer: ReturnType<typeof setTimeout> | null = null;

    source.onmessage = (msg) => {
      try {
        const evt = JSON.parse(msg.data) as WorkspaceRealtimeEvent;
        if (evt.type === 'pipeline_progress') {
          setLivePipelineEvents((prev) => [...prev.slice(-24), evt]);
        } else if (evt.type === 'workspace_updated') {
          refreshWorkspaceSilently(activeWorkspaceId);
          setRealtimeNotice(evt.payload.message);
          if (noticeTimer) clearTimeout(noticeTimer);
          noticeTimer = setTimeout(() => setRealtimeNotice(null), 5000);
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    return () => {
      if (noticeTimer) clearTimeout(noticeTimer);
      source.close();
    };
  }, [activeWorkspaceId, refreshWorkspaceSilently]);

  const handleSelectWorkspace = async (id: string) => {
    setActiveWorkspaceId(id);
    setEvidenceTarget(null);
    setCompareDocId(null);
    setRealtimeNotice(null);
    const ov = await api.getOverview(id);
    setOverview(ov);
    setRefreshTrigger((n) => n + 1);
  };

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null;
  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeNav)?.label ?? 'Overview';

  const openClaimEvidence = (claimId: string) => setEvidenceTarget({ kind: 'claim', claimId });
  const openChunkEvidence = (chunkId: string) => setEvidenceTarget({ kind: 'chunk', chunkId });

  return (
    <div className="flex min-h-screen bg-[#0B0D10] text-[#E6E9EF]">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-[#1F2632] bg-[#0D1016] lg:flex">
        <div className="flex h-14 items-center border-b border-[#1F2632] px-5">
          <span className="font-display text-lg font-bold tracking-tight text-[#E6E9EF] whitespace-nowrap">
            IMPACTMAP
          </span>
        </div>

        <div className="border-b border-[#1F2632] p-4">
          <label htmlFor="sidebar-workspace-select" className="block text-xs font-medium text-[#8D96A5]">
            Active Workspace
          </label>
          <select
            id="sidebar-workspace-select"
            value={activeWorkspaceId}
            onChange={(e) => handleSelectWorkspace(e.target.value)}
            className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#11141B] px-2.5 py-2 text-xs font-medium text-[#E6E9EF] focus:border-amber-500 focus:outline-none"
          >
            {workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
        </div>

        <nav aria-label="Primary Navigation" className="flex-1 space-y-1 p-3 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveNav(item.id)}
                className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-amber-500/15 text-amber-300'
                    : 'text-[#9BA3B2] hover:bg-[#141821] hover:text-[#E6E9EF]'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-[#697385]'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/70" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-50 flex w-64 flex-col border-r border-[#1F2632] bg-[#0D1016]">
            <div className="flex h-14 items-center justify-between border-b border-[#1F2632] px-5">
              <span className="font-display text-lg font-bold tracking-tight text-[#E6E9EF]">IMPACTMAP</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded p-1 text-[#8D96A5] hover:text-[#E6E9EF]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b border-[#1F2632] p-4">
              <select
                aria-label="Active workspace mobile"
                value={activeWorkspaceId}
                onChange={(e) => {
                  handleSelectWorkspace(e.target.value);
                  setMobileMenuOpen(false);
                }}
                className="w-full rounded-md border border-[#262E3D] bg-[#11141B] px-2.5 py-2 text-xs text-[#E6E9EF]"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
            </div>
            <nav className="flex-1 space-y-1 p-3 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveNav(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-xs font-medium ${
                      isActive ? 'bg-amber-500/15 text-amber-300' : 'text-[#9BA3B2] hover:bg-[#141821]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="flex h-14 items-center justify-between gap-4 border-b border-[#1F2632] bg-[#0D1016] px-4 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded p-1.5 text-[#9BA3B2] hover:bg-[#171B24] lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-[#8D96A5] truncate">
              <span className="font-medium text-[#CBD2DE] truncate">
                {activeWorkspace?.name ?? 'No Workspace'}
              </span>
              <span aria-hidden="true">/</span>
              <span className="text-[#E6E9EF] font-medium whitespace-nowrap">{activeNavLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveNav('chat')}
            className="rounded-md border border-[#262E3D] bg-[#171B24] px-3.5 py-1.5 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430] whitespace-nowrap shrink-0"
          >
            Ask Evidence Chat
          </button>
        </header>

        <main className="flex-1 p-4 md:p-8 max-w-[1360px] w-full mx-auto">
          {realtimeNotice && (
            <div className="mb-5 flex items-center justify-between gap-3 rounded-md border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
              <span>{realtimeNotice}</span>
              <button
                type="button"
                onClick={() => setRealtimeNotice(null)}
                className="text-amber-300 hover:text-amber-100"
                aria-label="Dismiss workspace update notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {activeNav === 'overview' && (
            <OverviewView
              data={overview}
              loading={loading}
              onNavigate={setActiveNav}
              onRefresh={() => loadGlobalState(activeWorkspaceId)}
              onOpenClaimEvidence={openClaimEvidence}
            />
          )}

          {activeNav === 'workspaces' && (
            <WorkspacesView
              workspaces={workspaces}
              activeWorkspaceId={activeWorkspaceId}
              onSelectWorkspace={handleSelectWorkspace}
              onRefresh={() => loadGlobalState()}
            />
          )}

          {activeNav !== 'overview' && activeNav !== 'workspaces' && !activeWorkspaceId && (
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-8 text-center">
              <p className="text-sm text-[#8D96A5]">Create or select a workspace first to access this module.</p>
              <button
                type="button"
                onClick={() => setActiveNav('workspaces')}
                className="mt-4 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E]"
              >
                Go to Workspaces
              </button>
            </div>
          )}

          {activeWorkspaceId && activeNav === 'documents' && (
            <DocumentsView
              workspaceId={activeWorkspaceId}
              onWorkspaceMutated={() => loadGlobalState(activeWorkspaceId)}
              onOpenClaimEvidence={openClaimEvidence}
              onCompareDocument={(docId) => {
                setCompareDocId(docId);
                setActiveNav('compare');
              }}
              livePipelineEvents={livePipelineEvents}
              onClearPipelineEvents={() => setLivePipelineEvents([])}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeWorkspaceId && activeNav === 'claims' && (
            <ClaimsExplorerView
              workspaceId={activeWorkspaceId}
              onOpenClaimEvidence={openClaimEvidence}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeWorkspaceId && activeNav === 'graph' && (
            <KnowledgeGraphView
              workspaceId={activeWorkspaceId}
              onOpenClaimEvidence={openClaimEvidence}
              onWorkspaceMutated={() => loadGlobalState(activeWorkspaceId)}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeWorkspaceId && activeNav === 'compare' && (
            <VersionComparisonView
              workspaceId={activeWorkspaceId}
              initialDocumentId={compareDocId}
              onNavigateToImpacts={() => setActiveNav('impacts')}
              onWorkspaceMutated={() => loadGlobalState(activeWorkspaceId)}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeWorkspaceId && activeNav === 'impacts' && (
            <ImpactAnalysisView
              workspaceId={activeWorkspaceId}
              onOpenClaimEvidence={openClaimEvidence}
              onWorkspaceMutated={() => loadGlobalState(activeWorkspaceId)}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeWorkspaceId && activeNav === 'chat' && (
            <AIChatView
              workspaceId={activeWorkspaceId}
              onOpenChunkEvidence={openChunkEvidence}
              onOpenClaimEvidence={openClaimEvidence}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeWorkspaceId && activeNav === 'reviews' && (
            <ReviewCenterView
              workspaceId={activeWorkspaceId}
              onWorkspaceMutated={() => loadGlobalState(activeWorkspaceId)}
              refreshTrigger={refreshTrigger}
            />
          )}

          {activeWorkspaceId && activeNav === 'reports' && (
            <ReportsView workspaceId={activeWorkspaceId} refreshTrigger={refreshTrigger} />
          )}

          {activeWorkspaceId && activeNav === 'settings' && (
            <SettingsView workspaceId={activeWorkspaceId} />
          )}
        </main>
      </div>

      {/* Evidence Provenance Inspector Drawer */}
      {activeWorkspaceId && (
        <EvidenceDrawer
          workspaceId={activeWorkspaceId}
          target={evidenceTarget}
          onClose={() => setEvidenceTarget(null)}
          onReviewed={() => loadGlobalState(activeWorkspaceId)}
        />
      )}
    </div>
  );
}
