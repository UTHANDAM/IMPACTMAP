import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileDiff,
  FilePlus2,
  FileText,
  History,
  Layers,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  Claim,
  DocumentChunk,
  DocumentRecord,
  DocumentVersion,
  WorkspaceRealtimeEvent,
} from '../shared/types';

const ALLOWED_EXTS = ['.pdf', '.docx', '.txt', '.md'];
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

type InspectorTab = 'chunks' | 'claims' | 'versions' | 'text';

interface DocumentsViewProps {
  workspaceId: string;
  onWorkspaceMutated: () => Promise<void>;
  onOpenClaimEvidence: (claimId: string) => void;
  onCompareDocument: (documentId: string) => void;
  livePipelineEvents: WorkspaceRealtimeEvent[];
  onClearPipelineEvents: () => void;
  refreshTrigger: number;
}

export const DocumentsView: React.FC<DocumentsViewProps> = ({
  workspaceId,
  onWorkspaceMutated,
  onOpenClaimEvidence,
  onCompareDocument,
  livePipelineEvents,
  onClearPipelineEvents,
  refreshTrigger,
}) => {
  const [documents, setDocuments] = useState<Array<DocumentRecord & { latestVersion?: DocumentVersion }>>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Paste/create form state
  const [showPasteForm, setShowPasteForm] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [pasteCategory, setPasteCategory] = useState('requirements');

  // Selected document details & version history
  const [selectedDoc, setSelectedDoc] = useState<DocumentRecord | null>(null);
  const [versions, setVersions] = useState<DocumentVersion[]>([]);
  const [activeVersionDetail, setActiveVersionDetail] = useState<{
    version: DocumentVersion;
    chunks: DocumentChunk[];
    claims: Claim[];
  } | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('chunks');

  // Upload new version modal state
  const [newVerContent, setNewVerContent] = useState('');
  const [newVerLabel, setNewVerLabel] = useState('');
  const [showNewVersionForm, setShowNewVersionForm] = useState(false);

  const selectDocument = useCallback(
    async (doc: DocumentRecord, preserveVersionId?: string) => {
      setSelectedDoc(doc);
      setShowNewVersionForm(false);
      try {
        const vRes = await api.listDocumentVersions(workspaceId, doc.id);
        setVersions(vRes.versions);
        if (vRes.versions.length > 0) {
          const targetVer =
            (preserveVersionId && vRes.versions.find((v) => v.id === preserveVersionId)) || vRes.versions[0];
          const detail = await api.getVersionDetails(workspaceId, doc.id, targetVer.id);
          setActiveVersionDetail(detail);
          setNewVerContent(detail.version.rawText);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load document versions');
      }
    },
    [workspaceId]
  );

  const loadDocs = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await api.listDocuments(workspaceId);
        setDocuments(res.documents);
        if (res.documents.length > 0) {
          const currentSelected = selectedDoc ? res.documents.find((d) => d.id === selectedDoc.id) : undefined;
          await selectDocument(currentSelected ?? res.documents[0]);
        } else {
          setSelectedDoc(null);
          setVersions([]);
          setActiveVersionDetail(null);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load documents');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [workspaceId, selectedDoc?.id, selectDocument]
  );

  useEffect(() => {
    setSelectedDoc(null);
    setActiveVersionDetail(null);
    loadDocs(false);
  }, [workspaceId]);

  useEffect(() => {
    if (refreshTrigger > 0) {
      loadDocs(true);
    }
  }, [refreshTrigger]);

  // Aggregate real-time SSE pipeline progress events per file
  const activePipelineJobs = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        filename: string;
        stage: string;
        progressPct: number;
        message: string;
        versionLabel?: string;
        timestamp: string;
      }
    >();
    for (const evt of livePipelineEvents) {
      if (evt.type !== 'pipeline_progress') continue;
      const filename = evt.payload.filename || evt.payload.documentId || 'Document';
      const key = filename;
      map.set(key, {
        key,
        filename,
        stage: evt.payload.stage ?? 'validating',
        progressPct: evt.payload.progressPct ?? 0,
        message: evt.payload.message,
        versionLabel: evt.payload.versionLabel,
        timestamp: evt.timestamp,
      });
    }
    return Array.from(map.values()).reverse();
  }, [livePipelineEvents]);

  const validateAndUploadFiles = async (rawFiles: File[]) => {
    if (rawFiles.length === 0) return;
    setError(null);
    setFeedback(null);

    const valid: File[] = [];
    const rejected: string[] = [];

    for (const f of rawFiles.slice(0, 10)) {
      const lower = f.name.toLowerCase();
      const hasValidExt = ALLOWED_EXTS.some((ext) => lower.endsWith(ext));
      if (!hasValidExt) {
        rejected.push(`${f.name} (unsupported extension — use PDF, DOCX, TXT, or MD)`);
      } else if (f.size <= 0) {
        rejected.push(`${f.name} (empty file)`);
      } else if (f.size > MAX_UPLOAD_BYTES) {
        rejected.push(`${f.name} (exceeds 15 MB limit)`);
      } else {
        valid.push(f);
      }
    }

    if (rawFiles.length > 10) {
      rejected.push('Maximum 10 files per upload batch.');
    }

    if (rejected.length > 0) {
      setError(`Upload validation rejected: ${rejected.join('; ')}`);
      if (valid.length === 0) return;
    }

    setUploading(true);
    try {
      const res = await api.uploadFiles(workspaceId, valid);
      const dupCount = res.results.filter((r) => r.duplicateDetected).length;
      const ocrCount = res.results.filter((r) => r.version.processingStatus === 'ocr_required').length;
      const newCount = res.results.length - dupCount;
      const claimCount = res.results.reduce((s, r) => s + r.claimsCreated, 0);
      setFeedback(
        `Processed ${newCount} new document(s) (${claimCount} claims extracted)` +
          `${dupCount > 0 ? `; skipped ${dupCount} duplicate(s)` : ''}` +
          `${ocrCount > 0 ? `; ${ocrCount} scanned PDF(s) flagged OCR-required` : ''}.`
      );
      await onWorkspaceMutated();
      await loadDocs(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    await validateAndUploadFiles(Array.from(fileList));
    e.target.value = '';
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length > 0) {
      await validateAndUploadFiles(dropped);
    }
  };

  const handleCreateTextDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteTitle.trim() || !pasteContent.trim()) {
      setError('Document title and content are required.');
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const res = await api.createTextDocument(workspaceId, {
        title: pasteTitle.trim(),
        content: pasteContent,
        docCategory: pasteCategory,
      });
      setPasteTitle('');
      setPasteContent('');
      setShowPasteForm(false);
      setFeedback(
        res.duplicateDetected
          ? 'Identical document already exists in this workspace (duplicate prevented).'
          : `Created "${res.document.title}" with ${res.claimsCreated} extracted claims.`
      );
      await onWorkspaceMutated();
      await loadDocs(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create document');
    } finally {
      setUploading(false);
    }
  };

  const handleUploadNewVersionFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedDoc) return;
    setUploading(true);
    setError(null);
    try {
      const res = await api.uploadNewVersion(workspaceId, selectedDoc.id, {
        file,
        versionLabel: newVerLabel || undefined,
      });
      setFeedback(
        res.duplicateDetected
          ? 'Uploaded file matches current version hash — no duplicate version created.'
          : `Uploaded ${res.version.versionLabel} (${res.changesDetected.length} change events detected).`
      );
      setShowNewVersionForm(false);
      await onWorkspaceMutated();
      await loadDocs(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload new version');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleSaveNewTextVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoc || !newVerContent.trim()) return;
    setUploading(true);
    setError(null);
    try {
      const res = await api.uploadNewVersion(workspaceId, selectedDoc.id, {
        content: newVerContent,
        versionLabel: newVerLabel || undefined,
      });
      setFeedback(
        res.duplicateDetected
          ? 'No content differences from current version — skipped duplicate.'
          : `Created ${res.version.versionLabel} with ${res.changesDetected.length} detected change event(s).`
      );
      setShowNewVersionForm(false);
      setNewVerLabel('');
      await onWorkspaceMutated();
      await loadDocs(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create version');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-[#E6E9EF]">Document Intelligence</h1>
          <p className="mt-1 text-sm text-[#8D96A5]">
            Multi-file PDF, DOCX, TXT, and Markdown ingestion with SHA-256 hashing, section-aware chunking, and immutable version tracking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0 md:flex-nowrap">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E] hover:bg-amber-400 whitespace-nowrap">
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Processing...' : 'Upload Files'}
            <input
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.md"
              onChange={handleFileUpload}
              disabled={uploading}
              className="sr-only"
            />
          </label>
          <button
            type="button"
            onClick={() => setShowPasteForm((v) => !v)}
            className="inline-flex items-center gap-2 rounded-md border border-[#262E3D] bg-[#171B24] px-3.5 py-2 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430] whitespace-nowrap"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            Create Markdown Spec
          </button>
        </div>
      </div>

      {/* Drag & Drop Multi-File Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`flex flex-col items-center justify-between gap-3 rounded-lg border border-dashed px-5 py-4 transition-colors sm:flex-row ${
          dragActive
            ? 'border-amber-400 bg-amber-500/10'
            : 'border-[#262E3D] bg-[#0E1218] hover:border-[#374257]'
        }`}
      >
        <div className="flex items-center gap-3 text-xs text-[#9BA3B2]">
          <Upload className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Drag and drop <span className="font-mono text-[#E6E9EF]">.pdf</span>,{' '}
            <span className="font-mono text-[#E6E9EF]">.docx</span>,{' '}
            <span className="font-mono text-[#E6E9EF]">.txt</span>, or{' '}
            <span className="font-mono text-[#E6E9EF]">.md</span> files here (max 15 MB per file, up to 10 files).
          </span>
        </div>
        <span className="font-mono text-[11px] text-[#697385] whitespace-nowrap">
          SHA-256 Deduplication · Section Chunking
        </span>
      </div>

      {/* Real-Time Pipeline Progress Feed */}
      {activePipelineJobs.length > 0 && (
        <section
          aria-label="Live Ingestion Pipeline"
          className="rounded-lg border border-[#262E3D] bg-[#11141B] p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
              Real-Time Processing Pipeline
            </h2>
            <button
              type="button"
              onClick={onClearPipelineEvents}
              className="inline-flex items-center gap-1 text-xs text-[#8D96A5] hover:text-[#E6E9EF]"
            >
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          </div>
          <div className="space-y-2.5">
            {activePipelineJobs.map((job) => {
              const isError = job.stage === 'error';
              const isDone = job.stage === 'completed' || job.stage === 'duplicate' || job.stage === 'ocr_required';
              return (
                <div key={job.key} className="rounded-md border border-[#1F2632] bg-[#0B0D10] p-3 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      {isDone && !isError && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />}
                      <span className="font-mono font-medium text-[#E6E9EF]">{job.filename}</span>
                      {job.versionLabel && (
                        <span className="font-mono text-[#8D96A5]">· {job.versionLabel}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[11px]">
                      <span className={isError ? 'text-red-400' : 'text-amber-300'}>
                        {job.stage.replace(/_/g, ' ')}
                      </span>
                      <span className="tabular-nums text-[#8D96A5]">{job.progressPct}%</span>
                    </div>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1A202B]">
                    <div
                      className={`h-full transition-all duration-300 ${
                        isError ? 'bg-red-500' : isDone ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(4, job.progressPct))}%` }}
                    />
                  </div>
                  <p className="text-xs text-[#9BA3B2]">{job.message}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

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

      {showPasteForm && (
        <form onSubmit={handleCreateTextDoc} className="rounded-lg border border-[#262E3D] bg-[#11141B] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#E6E9EF]">New Markdown / Text Document</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="paste-title" className="block text-xs font-medium text-[#9BA3B2]">
                Document Title
              </label>
              <input
                id="paste-title"
                type="text"
                value={pasteTitle}
                onChange={(e) => setPasteTitle(e.target.value)}
                placeholder="e.g. Cache Architecture Specification"
                className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 text-sm text-[#E6E9EF]"
              />
            </div>
            <div>
              <label htmlFor="paste-category" className="block text-xs font-medium text-[#9BA3B2]">
                Category
              </label>
              <select
                id="paste-category"
                value={pasteCategory}
                onChange={(e) => setPasteCategory(e.target.value)}
                className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] px-3 py-2 text-sm text-[#E6E9EF]"
              >
                <option value="requirements">Requirements</option>
                <option value="architecture">Architecture</option>
                <option value="api_spec">API Specification</option>
                <option value="database_schema">Database Schema</option>
                <option value="security">Security</option>
                <option value="testing">Testing Strategy</option>
                <option value="operations">Operations</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="paste-content" className="block text-xs font-medium text-[#9BA3B2]">
              Content
            </label>
            <textarea
              id="paste-content"
              rows={6}
              value={pasteContent}
              onChange={(e) => setPasteContent(e.target.value)}
              placeholder="# Specification Title&#10;&#10;## 1. Requirements&#10;- The service must..."
              className="mt-1.5 w-full rounded-md border border-[#262E3D] bg-[#0B0D10] p-3 font-mono text-xs text-[#E6E9EF]"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPasteForm(false)}
              className="rounded-md border border-[#262E3D] px-3.5 py-2 text-xs text-[#CBD2DE]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={uploading}
              className="rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-[#090B0E]"
            >
              Ingest & Extract Claims
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Document List */}
        <div className="lg:col-span-5 space-y-2">
          {loading ? (
            <div className="h-48 rounded-lg border border-[#1F2632] bg-[#11141B]" />
          ) : documents.length === 0 ? (
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-8 text-center">
              <FileText className="mx-auto h-6 w-6 text-[#697385]" />
              <p className="mt-2 text-sm text-[#8D96A5]">No documents in this workspace yet.</p>
            </div>
          ) : (
            documents.map((doc) => {
              const selected = selectedDoc?.id === doc.id;
              const status = doc.latestVersion?.processingStatus ?? 'processed';
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => selectDocument(doc)}
                  className={`w-full rounded-lg border p-4 text-left transition-colors ${
                    selected
                      ? 'border-amber-500/60 bg-[#151A23]'
                      : 'border-[#1F2632] bg-[#11141B] hover:border-[#2C3546]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-medium text-sm text-[#E6E9EF]">{doc.title}</span>
                    <span className="font-mono text-xs text-amber-400 shrink-0">
                      v{doc.currentVersionNumber}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#8D96A5]">
                    <span className="font-mono">{doc.filename}</span>
                    <span aria-hidden="true">·</span>
                    <span>{doc.docCategory}</span>
                    <span aria-hidden="true">·</span>
                    <span className={status === 'ocr_required' ? 'text-amber-400' : 'text-emerald-400'}>
                      {status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Right: Version History, Extracted Chunks, Claims & Raw Text */}
        <div className="lg:col-span-7">
          {selectedDoc && activeVersionDetail ? (
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-5 space-y-5">
              <div className="flex flex-col gap-3 border-b border-[#1F2632] pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[#E6E9EF]">{selectedDoc.title}</h2>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8D96A5]">
                    <span>
                      SHA-256: <code className="font-mono text-[#CBD2DE]">{activeVersionDetail.version.fileHash.slice(0, 12)}</code>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{activeVersionDetail.version.pageCount} page(s)</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{activeVersionDetail.chunks.length} chunks</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {(activeVersionDetail.version.byteSize / 1024).toFixed(1)} KB
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0 sm:flex-nowrap">
                  {versions.length >= 2 && (
                    <button
                      type="button"
                      onClick={() => onCompareDocument(selectedDoc.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#262E3D] bg-[#171B24] px-3 py-1.5 text-xs font-medium text-[#E6E9EF] hover:bg-[#1E2430] whitespace-nowrap"
                    >
                      <FileDiff className="h-3.5 w-3.5 text-amber-400" />
                      Compare Versions
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNewVersionForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 whitespace-nowrap"
                  >
                    <History className="h-3.5 w-3.5" />
                    Upload New Version
                  </button>
                </div>
              </div>

              {activeVersionDetail.version.processingStatus === 'ocr_required' && (
                <div className="flex items-start gap-2.5 rounded-md border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                  <div>
                    <div className="font-semibold">Scanned PDF — OCR Required</div>
                    <p className="mt-1 text-amber-100/80">{activeVersionDetail.version.processingNotes}</p>
                  </div>
                </div>
              )}

              {showNewVersionForm && (
                <form onSubmit={handleSaveNewTextVersion} className="rounded-md border border-[#262E3D] bg-[#0B0D10] p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E6E9EF]">
                      Upload Revision for {selectedDoc.title} (Preserves Historical Versions)
                    </span>
                    <label className="cursor-pointer text-xs font-medium text-amber-400 hover:text-amber-300">
                      Or upload file (.pdf/.docx/.md/.txt)
                      <input
                        type="file"
                        accept=".pdf,.docx,.txt,.md"
                        onChange={handleUploadNewVersionFile}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    value={newVerLabel}
                    onChange={(e) => setNewVerLabel(e.target.value)}
                    placeholder={`Version label (default v${selectedDoc.currentVersionNumber + 1}.0)`}
                    className="w-full rounded border border-[#262E3D] bg-[#11141B] px-3 py-1.5 text-xs text-[#E6E9EF]"
                  />
                  <textarea
                    rows={7}
                    value={newVerContent}
                    onChange={(e) => setNewVerContent(e.target.value)}
                    className="w-full rounded border border-[#262E3D] bg-[#11141B] p-3 font-mono text-xs text-[#E6E9EF]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewVersionForm(false)}
                      className="rounded border border-[#262E3D] px-3 py-1.5 text-xs text-[#CBD2DE]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={uploading}
                      className="rounded bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-[#090B0E]"
                    >
                      Save Version & Detect Changes
                    </button>
                  </div>
                </form>
              )}

              {/* Quick Version Switcher */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[#8D96A5]">Inspecting Version:</span>
                {versions.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={async () => {
                      const detail = await api.getVersionDetails(workspaceId, selectedDoc.id, v.id);
                      setActiveVersionDetail(detail);
                    }}
                    className={`rounded px-2.5 py-1 font-mono text-xs transition-colors ${
                      activeVersionDetail.version.id === v.id
                        ? 'bg-amber-500 text-[#090B0E] font-semibold'
                        : 'border border-[#262E3D] bg-[#171B24] text-[#CBD2DE] hover:bg-[#1E2430]'
                    }`}
                  >
                    {v.versionLabel}
                  </button>
                ))}
              </div>

              {/* Inspector Tabs */}
              <div role="tablist" aria-label="Document Inspector Views" className="flex flex-wrap gap-1 border-b border-[#1F2632]">
                <button
                  role="tab"
                  type="button"
                  aria-selected={activeTab === 'chunks'}
                  onClick={() => setActiveTab('chunks')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                    activeTab === 'chunks'
                      ? 'border-amber-400 text-amber-300'
                      : 'border-transparent text-[#8D96A5] hover:text-[#E6E9EF]'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  Section Chunks ({activeVersionDetail.chunks.length})
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={activeTab === 'claims'}
                  onClick={() => setActiveTab('claims')}
                  className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                    activeTab === 'claims'
                      ? 'border-amber-400 text-amber-300'
                      : 'border-transparent text-[#8D96A5] hover:text-[#E6E9EF]'
                  }`}
                >
                  Extracted Claims ({activeVersionDetail.claims.length})
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={activeTab === 'versions'}
                  onClick={() => setActiveTab('versions')}
                  className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                    activeTab === 'versions'
                      ? 'border-amber-400 text-amber-300'
                      : 'border-transparent text-[#8D96A5] hover:text-[#E6E9EF]'
                  }`}
                >
                  Version History ({versions.length})
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={activeTab === 'text'}
                  onClick={() => setActiveTab('text')}
                  className={`px-3 py-2 text-xs font-medium border-b-2 transition-colors ${
                    activeTab === 'text'
                      ? 'border-amber-400 text-amber-300'
                      : 'border-transparent text-[#8D96A5] hover:text-[#E6E9EF]'
                  }`}
                >
                  Extracted Text
                </button>
              </div>

              {/* Tab 1: Section-Aware Chunks */}
              {activeTab === 'chunks' && (
                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                  {activeVersionDetail.chunks.length === 0 ? (
                    <p className="text-xs text-[#8D96A5]">
                      No section chunks generated (either document has no extractable text or OCR is required).
                    </p>
                  ) : (
                    activeVersionDetail.chunks.map((chunk) => (
                      <div
                        key={chunk.id}
                        className="rounded-md border border-[#1F2632] bg-[#0B0D10] p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-amber-400">
                              Chunk #{chunk.chunkIndex + 1}
                            </span>
                            <span className="text-[#697385]">·</span>
                            <span className="font-medium text-[#E6E9EF]">§ {chunk.sectionTitle}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#8D96A5] tabular-nums">
                            <span>Page {chunk.pageNumber}</span>
                            <span>·</span>
                            <span>
                              Offsets {chunk.startOffset}–{chunk.endOffset}
                            </span>
                            <span>·</span>
                            <span>~{chunk.tokenEstimate} tokens</span>
                            <span>·</span>
                            <span>{chunk.embeddingModel}</span>
                          </div>
                        </div>
                        <pre className="whitespace-pre-wrap font-mono text-xs leading-relaxed text-[#A3ACBA]">
                          {chunk.content}
                        </pre>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Tab 2: Extracted Claims */}
              {activeTab === 'claims' && (
                <div className="space-y-2">
                  {activeVersionDetail.claims.length === 0 ? (
                    <p className="text-xs text-[#8D96A5]">No claims extracted from this version.</p>
                  ) : (
                    <div className="divide-y divide-[#1A202B] rounded-md border border-[#1F2632] bg-[#0D1016]">
                      {activeVersionDetail.claims.map((cl) => (
                        <div key={cl.id} className="flex items-start justify-between gap-3 p-3 text-xs">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 text-[#8D96A5]">
                              <span className="font-mono font-semibold text-amber-400">{cl.claimCode}</span>
                              <span>·</span>
                              <span>{cl.claimType.replace(/_/g, ' ')}</span>
                              <span>·</span>
                              <span>§ {cl.sectionTitle}</span>
                            </div>
                            <p className="text-[#E6E9EF]">{cl.claimText}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenClaimEvidence(cl.id)}
                            className="shrink-0 rounded border border-[#262E3D] px-2.5 py-1 text-xs text-amber-300 hover:bg-[#1A202B]"
                          >
                            Evidence
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Immutable Version History */}
              {activeTab === 'versions' && (
                <div className="space-y-2.5">
                  {versions.map((ver) => {
                    const isInspecting = activeVersionDetail.version.id === ver.id;
                    return (
                      <div
                        key={ver.id}
                        className={`rounded-md border p-3.5 text-xs ${
                          isInspecting
                            ? 'border-amber-500/50 bg-[#151A23]'
                            : 'border-[#1F2632] bg-[#0B0D10]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-amber-400">{ver.versionLabel}</span>
                            <span className="text-[#697385]">·</span>
                            <span className={ver.processingStatus === 'ocr_required' ? 'text-amber-300' : 'text-emerald-400'}>
                              {ver.processingStatus.replace(/_/g, ' ')}
                            </span>
                            {ver.versionNumber === selectedDoc.currentVersionNumber && (
                              <>
                                <span className="text-[#697385]">·</span>
                                <span className="text-[#CBD2DE] font-medium">Current</span>
                              </>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[11px] text-[#8D96A5]">
                              {new Date(ver.createdAt).toLocaleString()}
                            </span>
                            {!isInspecting && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const detail = await api.getVersionDetails(workspaceId, selectedDoc.id, ver.id);
                                  setActiveVersionDetail(detail);
                                }}
                                className="rounded border border-[#262E3D] px-2.5 py-1 text-xs text-[#CBD2DE] hover:bg-[#1A202B]"
                              >
                                Inspect
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="mt-2 grid grid-cols-1 gap-1 font-mono text-[11px] text-[#8D96A5] sm:grid-cols-2">
                          <div>File SHA-256: {ver.fileHash.slice(0, 20)}...</div>
                          <div>Text SHA-256: {ver.textHash.slice(0, 20)}...</div>
                          <div>Size: {(ver.byteSize / 1024).toFixed(1)} KB · {ver.pageCount} page(s)</div>
                          <div>Summary: {ver.extractedSummary ? `${ver.extractedSummary.slice(0, 56)}...` : '—'}</div>
                        </div>
                        {ver.processingNotes && (
                          <p className="mt-2 text-xs text-amber-200/80">{ver.processingNotes}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Tab 4: Raw Extracted Text */}
              {activeTab === 'text' && (
                <div className="space-y-2">
                  <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-md border border-[#1F2632] bg-[#0B0D10] p-4 font-mono text-xs leading-relaxed text-[#A3ACBA]">
                    {activeVersionDetail.version.rawText || 'No extractable text.'}
                  </pre>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-[#1F2632] bg-[#11141B] p-10 text-center text-sm text-[#8D96A5]">
              Select a document to inspect its section chunks, extracted claims, version history, and extracted text.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
