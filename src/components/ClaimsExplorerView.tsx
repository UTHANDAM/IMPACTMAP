import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, Search } from 'lucide-react';
import { api } from '../api/client';
import type { Claim } from '../shared/types';

interface ClaimsExplorerViewProps {
  workspaceId: string;
  onOpenClaimEvidence: (claimId: string) => void;
  refreshTrigger: number;
}

export const ClaimsExplorerView: React.FC<ClaimsExplorerViewProps> = ({
  workspaceId,
  onOpenClaimEvidence,
  refreshTrigger,
}) => {
  const [claims, setClaims] = useState<Claim[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [includeHistorical, setIncludeHistorical] = useState(false);

  const loadClaims = async () => {
    setLoading(true);
    try {
      const res = await api.listClaims(workspaceId, { includeHistorical });
      setClaims(res.claims);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClaims();
  }, [workspaceId, includeHistorical, refreshTrigger]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return claims.filter((c) => {
      if (typeFilter !== 'all' && c.claimType !== typeFilter) return false;
      if (statusFilter !== 'all' && c.verificationStatus !== statusFilter) return false;
      if (
        q &&
        !`${c.claimCode} ${c.claimText} ${c.supportingQuotation} ${c.documentTitle ?? ''} ${c.sectionTitle}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [claims, search, typeFilter, statusFilter]);

  const quickVerify = async (claimId: string) => {
    await api.submitReview(workspaceId, {
      targetType: 'claim',
      targetId: claimId,
      action: 'confirm',
      comment: 'Verified in Claims Explorer',
    });
    await loadClaims();
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-[#1F2632] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Claims Explorer</h1>
        <p className="mt-1 text-sm text-[#8D96A5]">
          Structured requirements, technical decisions, constraints, APIs, and test obligations anchored to verbatim quotations.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#697385]" />
          <input
            type="text"
            aria-label="Search claims"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by claim text, code, quote, or document..."
            className="w-full rounded-md border border-[#262E3D] bg-[#11141B] py-2 pl-9 pr-3 text-sm text-[#E6E9EF] placeholder-[#5A6373] focus:border-amber-500 focus:outline-none"
          />
        </div>

        <select
          aria-label="Filter by claim type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="rounded-md border border-[#262E3D] bg-[#11141B] px-3 py-2 text-xs text-[#E6E9EF]"
        >
          <option value="all">All Claim Types</option>
          <option value="requirement">Requirement</option>
          <option value="technical_decision">Technical Decision</option>
          <option value="constraint">Constraint</option>
          <option value="api_contract">API Contract</option>
          <option value="data_model">Data Model</option>
          <option value="security_requirement">Security Requirement</option>
          <option value="performance_requirement">Performance Requirement</option>
          <option value="test_requirement">Test Requirement</option>
          <option value="operational_procedure">Operational Procedure</option>
        </select>

        <select
          aria-label="Filter by verification status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-[#262E3D] bg-[#11141B] px-3 py-2 text-xs text-[#E6E9EF]"
        >
          <option value="all">All Statuses</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
          <option value="needs_verification">Needs Verification</option>
          <option value="rejected">Rejected</option>
        </select>

        <label className="inline-flex items-center gap-2 text-xs text-[#A3ACBA] cursor-pointer">
          <input
            type="checkbox"
            checked={includeHistorical}
            onChange={(e) => setIncludeHistorical(e.target.checked)}
            className="rounded border-[#262E3D] bg-[#11141B]"
          />
          Include superseded versions
        </label>
      </div>

      {/* Claims Table */}
      <div className="overflow-x-auto rounded-lg border border-[#1F2632] bg-[#11141B]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#1F2632] bg-[#0D1016] text-xs font-medium text-[#8D96A5]">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Claim & Supporting Quotation</th>
              <th className="px-4 py-3">Source & Location</th>
              <th className="px-4 py-3">Method</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1A202B]">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#8D96A5]">
                  Loading claims...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-xs text-[#8D96A5]">
                  No claims match your current filter.
                </td>
              </tr>
            ) : (
              filtered.map((cl) => (
                <tr key={cl.id} className="hover:bg-[#151923]">
                  <td className="px-4 py-3.5 align-top font-mono text-xs font-semibold text-amber-400 whitespace-nowrap">
                    {cl.claimCode}
                  </td>
                  <td className="px-4 py-3.5 align-top max-w-md space-y-1">
                    <div className="text-xs font-medium text-[#8D96A5]">
                      {cl.claimType.replace(/_/g, ' ')}
                    </div>
                    <div className="text-sm text-[#E6E9EF] leading-snug">{cl.claimText}</div>
                    <div className="font-mono text-xs text-[#7D8798] line-clamp-2">
                      "{cl.supportingQuotation}"
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs text-[#A3ACBA] whitespace-nowrap">
                    <div className="font-medium text-[#CBD2DE]">{cl.documentTitle}</div>
                    <div className="text-[#8D96A5]">
                      v{cl.versionNumber} · p.{cl.pageNumber} · {cl.sectionTitle}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs text-[#8D96A5] whitespace-nowrap">
                    <div>{cl.extractionMethod.replace(/_/g, ' ')}</div>
                    <div className="font-mono tabular-nums">{(cl.confidence * 100).toFixed(0)}% conf</div>
                  </td>
                  <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                    <span
                      className={`font-medium ${
                        cl.verificationStatus === 'verified'
                          ? 'text-emerald-400'
                          : cl.verificationStatus === 'rejected'
                            ? 'text-red-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {cl.verificationStatus.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 align-top text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenClaimEvidence(cl.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#262E3D] bg-[#171B24] px-2.5 py-1 text-xs text-[#E6E9EF] hover:bg-[#1E2430]"
                      >
                        <Eye className="h-3 w-3" />
                        Inspect
                      </button>
                      {cl.verificationStatus !== 'verified' && (
                        <button
                          type="button"
                          onClick={() => quickVerify(cl.id)}
                          aria-label={`Verify ${cl.claimCode}`}
                          className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs text-emerald-300 hover:bg-emerald-500/20"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Verify
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
