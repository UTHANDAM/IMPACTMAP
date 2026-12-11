import React, { useEffect, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { api } from '../api/client';

interface ReportsViewProps {
  workspaceId: string;
  refreshTrigger: number;
}

export const ReportsView: React.FC<ReportsViewProps> = ({ workspaceId, refreshTrigger }) => {
  const [report, setReport] = useState<Awaited<ReturnType<typeof api.getReportData>> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .getReportData(workspaceId)
      .then((res) => setReport(res))
      .finally(() => setLoading(false));
  }, [workspaceId, refreshTrigger]);

  const handleDownloadMarkdown = () => {
    if (!report) return;
    const blob = new Blob([report.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `impactmap-report-${workspaceId}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ unit: 'pt', format: 'letter' });
    const margin = 44;
    const maxWidth = 524;
    let y = 52;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text(report.title, margin, y);
    y += 20;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text(`Generated: ${report.generatedAt}`, margin, y);
    y += 22;

    doc.setTextColor(20);
    const lines = report.markdown.split('\n');
    for (const rawLine of lines) {
      if (rawLine.startsWith('# ')) continue;
      if (rawLine.startsWith('## ')) {
        y += 8;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
      }
      const wrapped = doc.splitTextToSize(rawLine.replace(/\*\*/g, '').replace(/`/g, '') || ' ', maxWidth);
      for (const w of wrapped) {
        if (y > 740) {
          doc.addPage();
          y = 48;
        }
        doc.text(w, margin, y);
        y += 13;
      }
    }

    doc.save(`impactmap-report-${workspaceId}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Intelligence Reports</h1>
          <p className="mt-1 text-sm text-[#8D96A5]">
            Generate verifiable audit reports covering document inventory, claims, evidence provenance, version diffs, impact findings, and human reviews.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={!report}
            onClick={handleDownloadMarkdown}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#262E3D] bg-[#171B24] px-3.5 py-2 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430] disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export Markdown (.md)
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
          >
            <FileText className="h-3.5 w-3.5" />
            Export PDF (.pdf)
          </button>
        </div>
      </div>

      {loading || !report ? (
        <p className="text-sm text-[#8D96A5]">Generating report from SQLite records...</p>
      ) : (
        <div className="rounded-lg border border-[#1F2632] bg-[#0B0D10] p-6">
          <div className="mb-4 flex items-center justify-between border-b border-[#1F2632] pb-3 text-xs text-[#8D96A5]">
            <span>{report.title}</span>
            <span className="font-mono tabular-nums">{new Date(report.generatedAt).toLocaleString()}</span>
          </div>
          <pre className="max-h-[600px] overflow-y-auto whitespace-pre-wrap font-mono text-xs leading-relaxed text-[#CBD2DE]">
            {report.markdown}
          </pre>
        </div>
      )}
    </div>
  );
};
