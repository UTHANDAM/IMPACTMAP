import React, { useEffect, useMemo, useState } from 'react';
import { Expand, Link2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';
import { api } from '../api/client';
import type { Claim, Relationship, RelationshipOrigin, RelationshipType } from '../shared/types';

interface KnowledgeGraphViewProps {
  workspaceId: string;
  onOpenClaimEvidence: (claimId: string) => void;
  onWorkspaceMutated: () => Promise<void>;
  refreshTrigger: number;
}

const REL_TYPES: RelationshipType[] = [
  'depends_on',
  'implements',
  'contradicts',
  'validates',
  'references',
  'supersedes',
  'affects',
  'derived_from',
  'related_to',
];

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  workspaceId,
  onOpenClaimEvidence,
  onWorkspaceMutated,
  refreshTrigger,
}) => {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [loading, setLoading] = useState(true);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [relTypeFilter, setRelTypeFilter] = useState<string>('all');
  const [originFilter, setOriginFilter] = useState<string>('all');
  const [expandAll, setExpandAll] = useState(false);

  // Zoom & pan
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Add manual relationship form
  const [showAddEdge, setShowAddEdge] = useState(false);
  const [newSourceId, setNewSourceId] = useState('');
  const [newTargetId, setNewTargetId] = useState('');
  const [newRelType, setNewRelType] = useState<RelationshipType>('depends_on');
  const [newNote, setNewNote] = useState('');

  const loadGraph = async () => {
    setLoading(true);
    try {
      const res = await api.getGraph(workspaceId);
      setClaims(res.claims);
      setRelationships(res.relationships);
      if (res.claims.length > 0 && !selectedNodeId) {
        // Default focal node: highest-degree claim so graph starts readable
        const degree = new Map<string, number>();
        for (const r of res.relationships) {
          degree.set(r.sourceClaimId, (degree.get(r.sourceClaimId) ?? 0) + 1);
          degree.set(r.targetClaimId, (degree.get(r.targetClaimId) ?? 0) + 1);
        }
        const topClaim = [...res.claims].sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))[0];
        if (topClaim) setSelectedNodeId(topClaim.id);
      }
      if (res.claims.length >= 2 && !newSourceId) {
        setNewSourceId(res.claims[0].id);
        setNewTargetId(res.claims[1].id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
    loadGraph();
  }, [workspaceId, refreshTrigger]);

  // Filter relationships first
  const filteredEdges = useMemo(() => {
    return relationships.filter((r) => {
      if (relTypeFilter !== 'all' && r.relationshipType !== relTypeFilter) return false;
      if (originFilter !== 'all' && r.origin !== originFilter) return false;
      return true;
    });
  }, [relationships, relTypeFilter, originFilter]);

  // Bounded readable subgraph: either 2-hop neighborhood around selectedNodeId or capped at 24 connected nodes
  const { visibleNodes, visibleEdges } = useMemo(() => {
    const claimMap = new Map(claims.map((c) => [c.id, c]));

    if (!expandAll && selectedNodeId && claimMap.has(selectedNodeId)) {
      const nodeSet = new Set<string>([selectedNodeId]);
      const directEdges = filteredEdges.filter((e) => {
        if (e.sourceClaimId === selectedNodeId) {
          nodeSet.add(e.targetClaimId);
          return true;
        }
        if (e.targetClaimId === selectedNodeId) {
          nodeSet.add(e.sourceClaimId);
          return true;
        }
        return false;
      });

      const nodes = Array.from(nodeSet)
        .map((id) => claimMap.get(id))
        .filter((c): c is Claim => Boolean(c));
      return { visibleNodes: nodes, visibleEdges: directEdges.slice(0, 14) };
    }

    // Fallback: connected nodes first, capped at 24 to prevent unreadable hairballs
    const connectedIds = new Set<string>();
    for (const e of filteredEdges) {
      connectedIds.add(e.sourceClaimId);
      connectedIds.add(e.targetClaimId);
    }
    const ordered = [
      ...claims.filter((c) => connectedIds.has(c.id)),
      ...claims.filter((c) => !connectedIds.has(c.id)),
    ].slice(0, 24);
    const orderedSet = new Set(ordered.map((c) => c.id));
    return {
      visibleNodes: ordered,
      visibleEdges: filteredEdges.filter((e) => orderedSet.has(e.sourceClaimId) && orderedSet.has(e.targetClaimId)),
    };
  }, [claims, filteredEdges, selectedNodeId, expandAll]);

  // Deterministic radial + column layout grouped by document category/title
  const layoutPositions = useMemo(() => {
    const pos = new Map<string, { x: number; y: number }>();
    const width = 920;
    const height = 560;
    const cx = width / 2;
    const cy = height / 2;

    if (visibleNodes.length === 0) return pos;

    // Place focal node in center if neighborhood mode, others in clean concentric rings by document
    const focal = !expandAll && selectedNodeId ? visibleNodes.find((n) => n.id === selectedNodeId) : null;
    const others = focal ? visibleNodes.filter((n) => n.id !== focal.id) : visibleNodes;

    if (focal) {
      pos.set(focal.id, { x: cx, y: cy });
    }

    const total = others.length;
    const rx = 340;
    const ry = 215;
    others.forEach((node, idx) => {
      const angle = (idx / Math.max(1, total)) * Math.PI * 2 - Math.PI / 2;
      const ringScale = total > 12 && idx % 2 === 1 ? 0.68 : 1;
      pos.set(node.id, {
        x: cx + Math.cos(angle) * rx * ringScale,
        y: cy + Math.sin(angle) * ry * ringScale,
      });
    });

    return pos;
  }, [visibleNodes, selectedNodeId, expandAll]);

  const selectedClaim = claims.find((c) => c.id === selectedNodeId) ?? null;
  const selectedEdge = relationships.find((r) => r.id === selectedEdgeId) ?? null;

  const handleAddEdge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceId || !newTargetId || newSourceId === newTargetId) return;
    await api.createRelationship(workspaceId, {
      sourceClaimId: newSourceId,
      targetClaimId: newTargetId,
      relationshipType: newRelType,
      provenanceNote: newNote || 'Manually verified dependency link',
    });
    setShowAddEdge(false);
    setNewNote('');
    await onWorkspaceMutated();
    await loadGraph();
  };

  const originStyle = (origin: RelationshipOrigin) => {
    if (origin === 'explicitly_documented') return { stroke: '#E6E9EF', dash: undefined, label: 'Explicitly Documented' };
    if (origin === 'human_confirmed') return { stroke: '#34D399', dash: undefined, label: 'Human Confirmed' };
    return { stroke: '#F59E0B', dash: '6 4', label: 'AI Inferred (Needs Review)' };
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-5 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Knowledge Dependency Graph</h1>
          <p className="mt-1 text-sm text-[#8D96A5]">
            Trace relationships across requirements, architecture, APIs, databases, and tests. Solid lines denote verified/explicit provenance; dashed amber lines denote AI-inferred links.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAddEdge((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-3.5 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 whitespace-nowrap shrink-0"
        >
          <Link2 className="h-3.5 w-3.5" />
          Link Claims
        </button>
      </div>

      {showAddEdge && (
        <form onSubmit={handleAddEdge} className="rounded-lg border border-[#262E3D] bg-[#11141B] p-4 grid grid-cols-1 gap-3 md:grid-cols-4">
          <select
            aria-label="Source claim"
            value={newSourceId}
            onChange={(e) => setNewSourceId(e.target.value)}
            className="rounded border border-[#262E3D] bg-[#0B0D10] px-2.5 py-2 text-xs text-[#E6E9EF]"
          >
            {claims.map((c) => (
              <option key={c.id} value={c.id}>
                {c.claimCode} — {c.claimText.slice(0, 42)}
              </option>
            ))}
          </select>
          <select
            aria-label="Relationship type"
            value={newRelType}
            onChange={(e) => setNewRelType(e.target.value as RelationshipType)}
            className="rounded border border-[#262E3D] bg-[#0B0D10] px-2.5 py-2 text-xs text-[#E6E9EF]"
          >
            {REL_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <select
            aria-label="Target claim"
            value={newTargetId}
            onChange={(e) => setNewTargetId(e.target.value)}
            className="rounded border border-[#262E3D] bg-[#0B0D10] px-2.5 py-2 text-xs text-[#E6E9EF]"
          >
            {claims.map((c) => (
              <option key={c.id} value={c.id}>
                {c.claimCode} — {c.claimText.slice(0, 42)}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="text"
              value={newNote}
              onChange={(e) => setNewNote(e.target.value)}
              placeholder="Provenance note..."
              className="flex-1 rounded border border-[#262E3D] bg-[#0B0D10] px-2.5 py-2 text-xs text-[#E6E9EF]"
            />
            <button type="submit" className="rounded bg-amber-500 px-3 py-2 text-xs font-semibold text-[#090B0E]">
              Save
            </button>
          </div>
        </form>
      )}

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter relationship type"
            value={relTypeFilter}
            onChange={(e) => setRelTypeFilter(e.target.value)}
            className="rounded-md border border-[#262E3D] bg-[#11141B] px-3 py-1.5 text-xs text-[#E6E9EF]"
          >
            <option value="all">All Relationship Types</option>
            {REL_TYPES.map((t) => (
              <option key={t} value={t}>
                {t.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter relationship origin"
            value={originFilter}
            onChange={(e) => setOriginFilter(e.target.value)}
            className="rounded-md border border-[#262E3D] bg-[#11141B] px-3 py-1.5 text-xs text-[#E6E9EF]"
          >
            <option value="all">All Provenance Origins</option>
            <option value="explicitly_documented">Explicitly Documented</option>
            <option value="human_confirmed">Human Confirmed</option>
            <option value="ai_inferred">AI Inferred (Unverified)</option>
          </select>

          <button
            type="button"
            onClick={() => setExpandAll((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs ${
              expandAll
                ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                : 'border-[#262E3D] bg-[#11141B] text-[#CBD2DE]'
            }`}
          >
            <Expand className="h-3.5 w-3.5" />
            {expandAll ? 'Showing Top 24 Connected' : 'Focused Neighborhood'}
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label="Zoom out graph"
            onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
            className="rounded border border-[#262E3D] bg-[#11141B] p-1.5 text-[#CBD2DE] hover:bg-[#1A202B]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="font-mono text-xs tabular-nums text-[#8D96A5] w-12 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in graph"
            onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.15).toFixed(2))))}
            className="rounded border border-[#262E3D] bg-[#11141B] p-1.5 text-[#CBD2DE] hover:bg-[#1A202B]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            aria-label="Reset graph view"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="rounded border border-[#262E3D] bg-[#11141B] p-1.5 text-[#CBD2DE] hover:bg-[#1A202B]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* SVG Interactive Graph Canvas */}
        <div className="lg:col-span-8 rounded-lg border border-[#1F2632] bg-[#0D1016] overflow-hidden">
          {loading ? (
            <div className="h-[520px] flex items-center justify-center text-sm text-[#8D96A5]">
              Building knowledge graph...
            </div>
          ) : visibleNodes.length === 0 ? (
            <div className="h-[520px] flex items-center justify-center text-sm text-[#8D96A5]">
              No claims available to visualize in this workspace.
            </div>
          ) : (
            <div className="relative">
              <svg
                viewBox="0 0 920 560"
                className="h-[520px] w-full select-none"
                data-testid="knowledge-graph-svg"
              >
                <defs>
                  <marker id="arrow-solid" markerWidth="8" markerHeight="8" refX="18" refY="4" orient="auto">
                    <path d="M0,0 L8,4 L0,8 Z" fill="#9BA3B2" />
                  </marker>
                  <marker id="arrow-amber" markerWidth="8" markerHeight="8" refX="18" refY="4" orient="auto">
                    <path d="M0,0 L8,4 L0,8 Z" fill="#F59E0B" />
                  </marker>
                </defs>

                <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`} style={{ transformOrigin: '460px 280px' }}>
                  {/* Edges */}
                  {visibleEdges.map((edge) => {
                    const p1 = layoutPositions.get(edge.sourceClaimId);
                    const p2 = layoutPositions.get(edge.targetClaimId);
                    if (!p1 || !p2) return null;
                    const st = originStyle(edge.origin);
                    const isSelectedEdge = selectedEdgeId === edge.id;
                    const mx = (p1.x + p2.x) / 2;
                    const my = (p1.y + p2.y) / 2;
                    return (
                      <g
                        key={edge.id}
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedEdgeId(edge.id);
                          setSelectedNodeId(null);
                        }}
                      >
                        <line
                          x1={p1.x}
                          y1={p1.y}
                          x2={p2.x}
                          y2={p2.y}
                          stroke={isSelectedEdge ? '#FBBF24' : st.stroke}
                          strokeOpacity={isSelectedEdge ? 1 : 0.45}
                          strokeWidth={isSelectedEdge ? 2.5 : 1.5}
                          strokeDasharray={st.dash}
                          markerEnd={edge.origin === 'ai_inferred' ? 'url(#arrow-amber)' : 'url(#arrow-solid)'}
                        />
                        <rect
                          x={mx - 36}
                          y={my - 9}
                          width={72}
                          height={18}
                          rx={4}
                          fill="#0D1016"
                          stroke="#262E3D"
                          strokeWidth={0.8}
                        />
                        <text
                          x={mx}
                          y={my + 3}
                          textAnchor="middle"
                          fill={edge.origin === 'ai_inferred' ? '#FBBF24' : '#A3ACBA'}
                          fontSize="9"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {edge.relationshipType.replace(/_/g, ' ')}
                        </text>
                      </g>
                    );
                  })}

                  {/* Nodes */}
                  {visibleNodes.map((node) => {
                    const pt = layoutPositions.get(node.id);
                    if (!pt) return null;
                    const isSelected = selectedNodeId === node.id;
                    return (
                      <g
                        key={node.id}
                        transform={`translate(${pt.x}, ${pt.y})`}
                        className="cursor-pointer"
                        onClick={() => {
                          setSelectedNodeId(node.id);
                          setSelectedEdgeId(null);
                        }}
                      >
                        <rect
                          x={-68}
                          y={-22}
                          width={136}
                          height={44}
                          rx={6}
                          fill={isSelected ? '#1C2230' : '#131720'}
                          stroke={isSelected ? '#F59E0B' : node.verificationStatus === 'verified' ? '#34D399' : '#2D3748'}
                          strokeWidth={isSelected ? 2 : 1.2}
                        />
                        <text
                          x={0}
                          y={-4}
                          textAnchor="middle"
                          fill={isSelected ? '#FBBF24' : '#E6E9EF'}
                          fontSize="11"
                          fontWeight="600"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {node.claimCode}
                        </text>
                        <text
                          x={0}
                          y={12}
                          textAnchor="middle"
                          fill="#8D96A5"
                          fontSize="9.5"
                          fontFamily="Plus Jakarta Sans, sans-serif"
                        >
                          {(node.documentTitle || '').slice(0, 20)}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-4 border-t border-[#1F2632] bg-[#11141B] px-4 py-2.5 text-xs text-[#8D96A5]">
                <span>Nodes: {visibleNodes.length} / {claims.length}</span>
                <span>·</span>
                <span>Edges: {visibleEdges.length} / {relationships.length}</span>
                <span>·</span>
                <span className="text-[#E6E9EF]">Solid = Explicitly Documented / Confirmed</span>
                <span>·</span>
                <span className="text-amber-400">Dashed = AI-Inferred (Needs Review)</span>
              </div>
            </div>
          )}
        </div>

        {/* Right: Selected Node or Edge Provenance Inspector */}
        <div className="lg:col-span-4 rounded-lg border border-[#1F2632] bg-[#11141B] p-5 space-y-4">
          {selectedClaim ? (
            <>
              <div className="border-b border-[#1F2632] pb-3">
                <div className="font-mono text-xs font-semibold text-amber-400">{selectedClaim.claimCode}</div>
                <h2 className="mt-1 text-sm font-semibold text-[#E6E9EF]">
                  {selectedClaim.documentTitle} · v{selectedClaim.versionNumber}
                </h2>
                <div className="mt-1 text-xs text-[#8D96A5]">
                  {selectedClaim.claimType.replace(/_/g, ' ')} · Status: {selectedClaim.verificationStatus}
                </div>
              </div>
              <p className="text-sm text-[#CBD2DE] leading-relaxed">{selectedClaim.claimText}</p>
              <div className="rounded border border-[#262E3D] bg-[#0B0D10] p-3 font-mono text-xs text-[#9BA3B2]">
                "{selectedClaim.supportingQuotation}"
              </div>
              <button
                type="button"
                onClick={() => onOpenClaimEvidence(selectedClaim.id)}
                className="w-full rounded-md bg-amber-500 px-3.5 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400"
              >
                Open Full Evidence Context
              </button>

              <div className="border-t border-[#1F2632] pt-3 space-y-2">
                <h3 className="text-xs font-semibold text-[#9BA3B2]">Connected Claims</h3>
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {relationships
                    .filter((r) => r.sourceClaimId === selectedClaim.id || r.targetClaimId === selectedClaim.id)
                    .map((r) => {
                      const isSource = r.sourceClaimId === selectedClaim.id;
                      const otherCode = isSource ? r.targetClaimCode : r.sourceClaimCode;
                      const otherId = isSource ? r.targetClaimId : r.sourceClaimId;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => setSelectedNodeId(otherId)}
                          className="w-full rounded border border-[#1F2632] bg-[#0D1016] p-2.5 text-left text-xs hover:border-[#2C3546]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-amber-400">{otherCode}</span>
                            <span className={r.origin === 'ai_inferred' ? 'text-amber-300' : 'text-emerald-400'}>
                              {r.relationshipType} ({r.origin.replace(/_/g, ' ')})
                            </span>
                          </div>
                          <p className="mt-1 text-[#8D96A5] line-clamp-2">{r.provenanceNote}</p>
                        </button>
                      );
                    })}
                </div>
              </div>
            </>
          ) : selectedEdge ? (
            <>
              <div className="border-b border-[#1F2632] pb-3">
                <div className="text-xs font-semibold text-amber-400">Relationship Provenance</div>
                <h2 className="mt-1 font-mono text-sm font-semibold text-[#E6E9EF]">
                  {selectedEdge.sourceClaimCode} → {selectedEdge.relationshipType} → {selectedEdge.targetClaimCode}
                </h2>
              </div>
              <div className="space-y-2 text-xs text-[#CBD2DE]">
                <div>
                  Origin:{' '}
                  <span className={selectedEdge.origin === 'ai_inferred' ? 'text-amber-400 font-medium' : 'text-emerald-400 font-medium'}>
                    {selectedEdge.origin.replace(/_/g, ' ')}
                  </span>
                </div>
                <div>Verification: {selectedEdge.verificationStatus}</div>
                <div className="font-mono tabular-nums">Confidence: {(selectedEdge.confidence * 100).toFixed(0)}%</div>
              </div>
              <div className="rounded border border-[#262E3D] bg-[#0B0D10] p-3 text-xs text-[#A3ACBA] leading-relaxed">
                {selectedEdge.provenanceNote}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedNodeId(selectedEdge.sourceClaimId)}
                  className="flex-1 rounded border border-[#262E3D] px-3 py-1.5 text-xs text-[#E6E9EF]"
                >
                  Inspect {selectedEdge.sourceClaimCode}
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedNodeId(selectedEdge.targetClaimId)}
                  className="flex-1 rounded border border-[#262E3D] px-3 py-1.5 text-xs text-[#E6E9EF]"
                >
                  Inspect {selectedEdge.targetClaimCode}
                </button>
              </div>
            </>
          ) : (
            <p className="text-xs text-[#8D96A5]">
              Select any claim node or relationship edge on the graph to inspect provenance, supporting evidence, and connected obligations.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
