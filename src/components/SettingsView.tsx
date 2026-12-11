import React, { useEffect, useState } from 'react';
import { CheckCircle2, Cpu, Play, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../api/client';
import type { EvaluationSuiteReport } from '../shared/types';

interface SettingsViewProps {
  workspaceId: string;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ workspaceId }) => {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof api.getSettingsStatus>> | null>(null);
  const [evalReport, setEvalReport] = useState<EvaluationSuiteReport | null>(null);
  const [runningEval, setRunningEval] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const loadStatus = () => {
    api.getSettingsStatus().then(setStatus);
  };

  useEffect(() => {
    loadStatus();
  }, [workspaceId]);

  const handleReindex = async () => {
    setReindexing(true);
    setMessage(null);
    try {
      const res = await api.reindexWorkspace(workspaceId);
      setMessage(`Re-indexed ${res.reindexed} document chunk embeddings using ${res.providerStatus.embeddingModel}.`);
      loadStatus();
    } finally {
      setReindexing(false);
    }
  };

  const handleRunEval = async () => {
    setRunningEval(true);
    try {
      const res = await api.runEvaluation(workspaceId);
      setEvalReport(res);
      loadStatus();
    } finally {
      setRunningEval(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-[#1F2632] pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Platform Settings & Evaluation</h1>
        <p className="mt-1 text-sm text-[#8D96A5]">
          Model provider configuration, lightweight vector indexing, real memory telemetry, security controls, and live verification benchmarks.
        </p>
      </div>

      {message && (
        <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {message}
        </div>
      )}

      {status && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Model Provider Status */}
          <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[#1F2632] pb-3">
              <h2 className="text-sm font-semibold text-[#E6E9EF]">AI Provider Architecture</h2>
              <button
                type="button"
                disabled={reindexing}
                onClick={handleReindex}
                className="inline-flex items-center gap-1.5 rounded border border-[#262E3D] bg-[#171B24] px-3 py-1.5 text-xs text-[#E6E9EF] hover:bg-[#1E2430] disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {reindexing ? 'Re-indexing...' : 'Re-index Workspace Vectors'}
              </button>
            </div>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between">
                <dt className="text-[#8D96A5]">Active Provider</dt>
                <dd className="font-mono font-semibold text-amber-400">{status.providerStatus.activeProvider}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8D96A5]">Gemini Server Key</dt>
                <dd className="font-mono text-[#CBD2DE]">
                  {status.providerStatus.geminiConfigured ? 'Configured server-side' : 'Not configured (using deterministic fallback)'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8D96A5]">Text Reasoning Model</dt>
                <dd className="font-mono text-[#CBD2DE]">{status.providerStatus.geminiModel}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8D96A5]">Embedding Indexer</dt>
                <dd className="font-mono text-[#CBD2DE]">{status.providerStatus.embeddingModel}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8D96A5]">API Calls This Session</dt>
                <dd className="font-mono tabular-nums text-[#CBD2DE]">{status.providerStatus.callsMade}</dd>
              </div>
            </dl>
            <p className="text-xs text-[#7D8798] leading-relaxed">
              API usage is subject to external provider quotas and rate limits. When no API key is active or a quota error occurs, IMPACTMAP degrades gracefully to deterministic rule extraction and local 256-dim dense vector retrieval without fabricating AI outputs.
            </p>
          </section>

          {/* Resource Footprint & Security Controls */}
          <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-[#1F2632] pb-3">
              <Cpu className="h-4 w-4 text-amber-400" />
              <h2 className="text-sm font-semibold text-[#E6E9EF]">Runtime Resource Budget (8 GB Max RAM)</h2>
            </div>
            <dl className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <dt className="text-[#8D96A5]">Process RSS</dt>
                <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#E6E9EF]">
                  {status.runtime.rssMb} MB
                </dd>
              </div>
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <dt className="text-[#8D96A5]">JS Heap Used</dt>
                <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#E6E9EF]">
                  {status.runtime.heapUsedMb} MB
                </dd>
              </div>
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <dt className="text-[#8D96A5]">Node Runtime</dt>
                <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-[#CBD2DE]">
                  {status.runtime.nodeVersion}
                </dd>
              </div>
            </dl>

            <div className="space-y-1.5 pt-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#9BA3B2]">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Active Security & Isolation Safeguards
              </div>
              <ul className="space-y-1 text-xs text-[#A3ACBA]">
                {status.securityBoundaries.map((b) => (
                  <li key={b}>• {b}</li>
                ))}
              </ul>
            </div>
          </section>
        </div>
      )}

      {/* Live Evaluation Benchmark Suite */}
      <section className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5 space-y-4">
        <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[#E6E9EF]">Live Platform Evaluation Benchmark</h2>
            <p className="text-xs text-[#8D96A5]">
              Executes real deterministic & retrieval checks against the active SQLite workspace and measures actual latency and RAM.
            </p>
          </div>
          <button
            type="button"
            disabled={runningEval}
            onClick={handleRunEval}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {runningEval ? 'Running Benchmark...' : 'Run Evaluation Suite'}
          </button>
        </div>

        {evalReport ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 text-xs">
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <div className="text-[#8D96A5]">Tests Passed</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-emerald-400">
                  {evalReport.passedTests} / {evalReport.totalTests}
                </div>
              </div>
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <div className="text-[#8D96A5]">Citation Precision</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6E9EF]">
                  {(evalReport.metrics.citationPrecision * 100).toFixed(1)}%
                </div>
              </div>
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <div className="text-[#8D96A5]">Numeric Change F1</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6E9EF]">
                  {(evalReport.metrics.changeDetectionF1 * 100).toFixed(0)}%
                </div>
              </div>
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <div className="text-[#8D96A5]">Avg Latency</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6E9EF]">
                  {evalReport.metrics.avgLatencyMs} ms
                </div>
              </div>
              <div className="rounded border border-[#1F2632] bg-[#0B0D10] p-3">
                <div className="text-[#8D96A5]">Measured RSS</div>
                <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#E6E9EF]">
                  {evalReport.metrics.peakRssMb} MB
                </div>
              </div>
            </div>

            <div className="overflow-x-auto rounded border border-[#1F2632]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1F2632] bg-[#0D1016] text-[#8D96A5]">
                  <tr>
                    <th className="px-4 py-2.5">Test Case</th>
                    <th className="px-4 py-2.5">Category</th>
                    <th className="px-4 py-2.5">Result</th>
                    <th className="px-4 py-2.5 text-right">Latency</th>
                    <th className="px-4 py-2.5">Measured Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1A202B]">
                  {evalReport.results.map((r) => (
                    <tr key={r.testName}>
                      <td className="px-4 py-2.5 font-medium text-[#E6E9EF]">{r.testName}</td>
                      <td className="px-4 py-2.5 text-[#8D96A5]">{r.category}</td>
                      <td className="px-4 py-2.5">
                        {r.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" /> Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-red-400">
                            <XCircle className="h-3.5 w-3.5" /> Fail
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#CBD2DE]">
                        {r.latencyMs} ms
                      </td>
                      <td className="px-4 py-2.5 text-[#A3ACBA]">{r.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <p className="text-xs text-[#8D96A5]">
            Click "Run Evaluation Suite" to execute live tests across document parsing, numeric diffing, citation verification, prompt injection defense, and workspace isolation.
          </p>
        )}
      </section>
    </div>
  );
};
