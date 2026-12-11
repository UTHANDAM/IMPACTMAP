import React, { useState } from 'react';
import { Check, FolderPlus, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import type { Workspace, WorkspaceStats } from '../shared/types';
import { ConfirmDialog } from './ConfirmDialog';

interface WorkspacesViewProps {
  workspaces: Array<Workspace & { stats: WorkspaceStats }>;
  activeWorkspaceId: string;
  onSelectWorkspace: (id: string) => void;
  onRefresh: () => Promise<void>;
}

export const WorkspacesView: React.FC<WorkspacesViewProps> = ({
  workspaces,
  activeWorkspaceId,
  onSelectWorkspace,
  onRefresh,
}) => {
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Workspace | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setError('Please enter a workspace name.');
      return;
    }
    setCreating(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.createWorkspace({ name: newName.trim(), description: newDesc.trim() });
      setNewName('');
      setNewDesc('');
      await onRefresh();
      onSelectWorkspace(res.workspace.id);
      setFeedback(`Workspace "${res.workspace.name}" created and activated.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (ws: Workspace) => {
    setEditingId(ws.id);
    setEditName(ws.name);
    setEditDesc(ws.description);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim()) return;
    setError(null);
    try {
      await api.renameWorkspace(id, { name: editName.trim(), description: editDesc.trim() });
      setEditingId(null);
      await onRefresh();
      setFeedback('Workspace updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rename workspace');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError(null);
    try {
      await api.deleteWorkspace(deleteTarget.id);
      setDeleteTarget(null);
      await onRefresh();
      setFeedback(`Workspace "${deleteTarget.name}" permanently deleted.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete workspace');
    }
  };

  const handleSeedDemo = async () => {
    setError(null);
    try {
      const res = await api.seedDemoWorkspace();
      await onRefresh();
      onSelectWorkspace(res.workspaceId);
      setFeedback(res.alreadyExisted ? 'Switched to Engineering Knowledge Base sample workspace.' : 'Sample Engineering Knowledge Base created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to seed sample workspace');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Workspaces</h1>
          <p className="mt-1 text-sm text-[#8D96A5]">
            Strict logical isolation keeps documents, claims, graphs, conversations, and impact analyses separated per workspace.
          </p>
        </div>
        <button
          type="button"
          onClick={handleSeedDemo}
          className="inline-flex items-center gap-2 rounded-md border border-[#262E3D] bg-[#171B24] px-3.5 py-2 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430] whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Restore Sample Engineering Workspace
        </button>
      </div>

      {feedback && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-md border border-red-900/60 bg-red-950/30 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Create Workspace Form */}
      <form onSubmit={handleCreate} className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5">
        <h2 className="text-sm font-semibold text-[#E6E9EF]">Create Isolated Workspace</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="ws-name-input" className="block text-xs font-medium text-[#9BA3B2]">
              Workspace Name
            </label>
            <input
              id="ws-name-input"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Payments Core Architecture"
              className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 text-sm text-[#E6E9EF] placeholder-[#5A6373] focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="ws-desc-input" className="block text-xs font-medium text-[#9BA3B2]">
              Description
            </label>
            <input
              id="ws-desc-input"
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Scope and purpose of this knowledge base"
              className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 text-sm text-[#E6E9EF] placeholder-[#5A6373] focus:border-amber-500 focus:outline-none"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 disabled:opacity-50 md:w-auto whitespace-nowrap"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              {creating ? 'Creating...' : 'Create Workspace'}
            </button>
          </div>
        </div>
      </form>

      {/* Workspaces Table */}
      <div className="overflow-x-auto rounded-lg border border-[#1F2632] bg-[#11141B]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#1F2632] bg-[#0D1016] text-xs font-medium text-[#8D96A5]">
            <tr>
              <th className="px-4 py-3">Workspace</th>
              <th className="px-4 py-3 text-right">Docs</th>
              <th className="px-4 py-3 text-right">Versions</th>
              <th className="px-4 py-3 text-right">Claims</th>
              <th className="px-4 py-3 text-right">Relations</th>
              <th className="px-4 py-3 text-right">Impacts</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1A202B]">
            {workspaces.map((ws) => {
              const isActive = ws.id === activeWorkspaceId;
              const isEditing = editingId === ws.id;
              return (
                <tr key={ws.id} className={isActive ? 'bg-amber-500/[0.04]' : 'hover:bg-[#151923]'}>
                  <td className="px-4 py-3.5">
                    {isEditing ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          aria-label="Edit workspace name"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="w-full rounded border border-[#262E3D] bg-[#0B0D10] px-2.5 py-1 text-sm text-[#E6E9EF]"
                        />
                        <input
                          type="text"
                          aria-label="Edit workspace description"
                          value={editDesc}
                          onChange={(e) => setEditDesc(e.target.value)}
                          className="w-full rounded border border-[#262E3D] bg-[#0B0D10] px-2.5 py-1 text-xs text-[#A3ACBA]"
                        />
                      </div>
                    ) : (
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-[#E6E9EF]">{ws.name}</span>
                          {ws.isSample && (
                            <span className="text-xs text-amber-400">· Sample Data</span>
                          )}
                          {isActive && (
                            <span className="text-xs font-medium text-emerald-400">· Active</span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-[#8D96A5]">{ws.description || 'No description'}</p>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#CBD2DE]">
                    {ws.stats.documentCount}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#CBD2DE]">
                    {ws.stats.versionCount}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#CBD2DE]">
                    {ws.stats.claimCount}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#CBD2DE]">
                    {ws.stats.relationshipCount}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#CBD2DE]">
                    {ws.stats.impactFindingCount}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      {isEditing ? (
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(ws.id)}
                          className="inline-flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-xs font-semibold text-[#090B0E]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Save
                        </button>
                      ) : (
                        <>
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => onSelectWorkspace(ws.id)}
                              className="rounded border border-[#262E3D] bg-[#171B24] px-2.5 py-1 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430]"
                            >
                              Switch
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => startEdit(ws)}
                            aria-label={`Rename workspace ${ws.name}`}
                            className="rounded p-1.5 text-[#8D96A5] hover:bg-[#1E2430] hover:text-[#E6E9EF]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(ws)}
                            aria-label={`Delete workspace ${ws.name}`}
                            className="rounded p-1.5 text-[#8D96A5] hover:bg-red-950/50 hover:text-red-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Workspace"
        description={`Are you sure you want to permanently delete "${deleteTarget?.name}" and all of its documents, versions, claims, graph edges, and conversations? This action cannot be undone.`}
        confirmLabel="Delete Workspace"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
