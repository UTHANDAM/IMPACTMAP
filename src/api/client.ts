import type {
  AIProviderStatus,
  ChangeEvent,
  ChatMessage,
  Claim,
  Conversation,
  DocumentChunk,
  DocumentRecord,
  DocumentVersion,
  EvaluationSuiteReport,
  Evidence,
  ImpactFinding,
  Relationship,
  Review,
  VersionComparisonResult,
  Workspace,
  WorkspaceStats,
} from '../shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: text };
  }
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export interface OverviewResponse {
  globalCounts: {
    totalWorkspaces: number;
    totalDocuments: number;
    totalVersions: number;
    totalClaims: number;
    verifiedClaims: number;
    totalRelationships: number;
    totalChanges: number;
    potentialImpacts: number;
    confirmedConflicts: number;
    pendingReviews: number;
  };
  activeWorkspace: Workspace | null;
  activeStats: WorkspaceStats | null;
  recentChanges: ChangeEvent[];
  recentFindings: ImpactFinding[];
  recentReviews: Review[];
  providerStatus: AIProviderStatus;
}

export const api = {
  getOverview: (workspaceId?: string) =>
    request<OverviewResponse>(`/api/overview${workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : ''}`),

  listWorkspaces: () =>
    request<{ workspaces: Array<Workspace & { stats: WorkspaceStats }> }>('/api/workspaces'),

  createWorkspace: (payload: { name: string; description?: string }) =>
    request<{ workspace: Workspace & { stats: WorkspaceStats } }>('/api/workspaces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  renameWorkspace: (id: string, payload: { name: string; description?: string }) =>
    request<{ workspace: Workspace & { stats: WorkspaceStats } }>(`/api/workspaces/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  deleteWorkspace: (id: string) =>
    request<{ deleted: boolean }>(`/api/workspaces/${id}`, { method: 'DELETE' }),

  seedDemoWorkspace: () =>
    request<{ workspaceId: string; alreadyExisted: boolean }>('/api/demo/seed', { method: 'POST' }),

  triggerDemoPrdV2: (workspaceId: string) =>
    request<{
      document: DocumentRecord;
      version: DocumentVersion;
      duplicateDetected: boolean;
      changesDetected: ChangeEvent[];
      impactFindingsGenerated: number;
    }>(`/api/workspaces/${workspaceId}/demo-upload-v2`, { method: 'POST' }),

  listDocuments: (workspaceId: string) =>
    request<{ documents: Array<DocumentRecord & { latestVersion?: DocumentVersion }> }>(
      `/api/workspaces/${workspaceId}/documents`
    ),

  uploadFiles: async (workspaceId: string, files: File[], docCategory?: string) => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    if (docCategory) form.append('docCategory', docCategory);
    return request<{
      results: Array<{
        document: DocumentRecord;
        version: DocumentVersion;
        duplicateDetected: boolean;
        claimsCreated: number;
        changesDetected: ChangeEvent[];
      }>;
    }>(`/api/workspaces/${workspaceId}/documents/upload`, {
      method: 'POST',
      body: form,
    });
  },

  createTextDocument: (
    workspaceId: string,
    payload: { title: string; filename?: string; content: string; docCategory?: string }
  ) =>
    request<{
      document: DocumentRecord;
      version: DocumentVersion;
      duplicateDetected: boolean;
      claimsCreated: number;
    }>(`/api/workspaces/${workspaceId}/documents/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  uploadNewVersion: async (
    workspaceId: string,
    documentId: string,
    payload: { file?: File; content?: string; versionLabel?: string }
  ) => {
    if (payload.file) {
      const form = new FormData();
      form.append('file', payload.file);
      if (payload.versionLabel) form.append('versionLabel', payload.versionLabel);
      return request<{
        document: DocumentRecord;
        version: DocumentVersion;
        duplicateDetected: boolean;
        claimsCreated: number;
        changesDetected: ChangeEvent[];
      }>(`/api/workspaces/${workspaceId}/documents/${documentId}/versions`, {
        method: 'POST',
        body: form,
      });
    }
    return request<{
      document: DocumentRecord;
      version: DocumentVersion;
      duplicateDetected: boolean;
      claimsCreated: number;
      changesDetected: ChangeEvent[];
    }>(`/api/workspaces/${workspaceId}/documents/${documentId}/versions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: payload.content, versionLabel: payload.versionLabel }),
    });
  },

  listDocumentVersions: (workspaceId: string, documentId: string) =>
    request<{ versions: DocumentVersion[] }>(`/api/workspaces/${workspaceId}/documents/${documentId}/versions`),

  getVersionDetails: (workspaceId: string, documentId: string, versionId: string) =>
    request<{ version: DocumentVersion; chunks: DocumentChunk[]; claims: Claim[] }>(
      `/api/workspaces/${workspaceId}/documents/${documentId}/versions/${versionId}/details`
    ),

  listClaims: (
    workspaceId: string,
    params?: { documentId?: string; claimType?: string; verificationStatus?: string; includeHistorical?: boolean }
  ) => {
    const qs = new URLSearchParams();
    if (params?.documentId) qs.set('documentId', params.documentId);
    if (params?.claimType) qs.set('claimType', params.claimType);
    if (params?.verificationStatus) qs.set('verificationStatus', params.verificationStatus);
    if (params?.includeHistorical) qs.set('includeHistorical', 'true');
    const q = qs.toString();
    return request<{ claims: Claim[] }>(`/api/workspaces/${workspaceId}/claims${q ? `?${q}` : ''}`);
  },

  getClaimEvidence: (workspaceId: string, claimId: string) =>
    request<{ claim: Claim; evidence: Evidence[]; surroundingText: string }>(
      `/api/workspaces/${workspaceId}/claims/${claimId}/evidence`
    ),

  getChunkContext: (workspaceId: string, chunkId: string) =>
    request<{
      chunkId: string;
      documentId: string;
      documentTitle: string;
      versionId: string;
      versionNumber: number;
      pageNumber: number;
      sectionTitle: string;
      content: string;
      documentExcerpt: string;
    }>(`/api/workspaces/${workspaceId}/chunks/${chunkId}`),

  getGraph: (workspaceId: string) =>
    request<{ claims: Claim[]; relationships: Relationship[]; documents: DocumentRecord[] }>(
      `/api/workspaces/${workspaceId}/graph`
    ),

  createRelationship: (
    workspaceId: string,
    payload: { sourceClaimId: string; targetClaimId: string; relationshipType: string; provenanceNote: string }
  ) =>
    request<{ relationship: Relationship }>(`/api/workspaces/${workspaceId}/relationships`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  compareVersions: (workspaceId: string, documentId: string, fromVersionId: string, toVersionId: string) =>
    request<VersionComparisonResult>(
      `/api/workspaces/${workspaceId}/compare?documentId=${encodeURIComponent(documentId)}&fromVersionId=${encodeURIComponent(fromVersionId)}&toVersionId=${encodeURIComponent(toVersionId)}`
    ),

  listChanges: (workspaceId: string) =>
    request<{ changes: ChangeEvent[] }>(`/api/workspaces/${workspaceId}/changes`),

  analyzeChangeImpact: (workspaceId: string, changeId: string) =>
    request<{ findings: ImpactFinding[] }>(`/api/workspaces/${workspaceId}/changes/${changeId}/analyze`, {
      method: 'POST',
    }),

  listImpacts: (workspaceId: string) =>
    request<{ findings: ImpactFinding[] }>(`/api/workspaces/${workspaceId}/impacts`),

  getReviewQueue: (workspaceId: string) =>
    request<{
      claims: Claim[];
      relationships: Relationship[];
      changes: ChangeEvent[];
      findings: ImpactFinding[];
      history: Review[];
    }>(`/api/workspaces/${workspaceId}/reviews`),

  submitReview: (
    workspaceId: string,
    payload: {
      targetType: 'claim' | 'relationship' | 'change_event' | 'impact_finding';
      targetId: string;
      action: 'confirm' | 'reject' | 'edit' | 'investigate' | 'needs_verification';
      comment?: string;
      editedText?: string;
    }
  ) =>
    request<{ review: Review }>(`/api/workspaces/${workspaceId}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  listConversations: (workspaceId: string) =>
    request<{ conversations: Conversation[] }>(`/api/workspaces/${workspaceId}/conversations`),

  createConversation: (workspaceId: string, title?: string) =>
    request<{ conversation: Conversation }>(`/api/workspaces/${workspaceId}/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    }),

  listMessages: (workspaceId: string, conversationId: string) =>
    request<{ messages: ChatMessage[] }>(`/api/workspaces/${workspaceId}/conversations/${conversationId}/messages`),

  askQuestion: (
    workspaceId: string,
    conversationId: string,
    payload: { question: string; documentId?: string; versionId?: string }
  ) =>
    request<{ userMessage: ChatMessage; assistantMessage: ChatMessage }>(
      `/api/workspaces/${workspaceId}/conversations/${conversationId}/ask`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),

  getReportData: (workspaceId: string) =>
    request<{
      title: string;
      generatedAt: string;
      markdown: string;
      structured: {
        workspace: Workspace;
        stats: WorkspaceStats;
        documents: DocumentRecord[];
        claims: Claim[];
        changes: ChangeEvent[];
        findings: ImpactFinding[];
        reviews: Review[];
      };
    }>(`/api/workspaces/${workspaceId}/report?format=json`),

  getSettingsStatus: () =>
    request<{
      providerStatus: AIProviderStatus;
      runtime: {
        nodeVersion: string;
        platform: string;
        rssMb: number;
        heapUsedMb: number;
        heapTotalMb: number;
        ramBudgetMb: number;
      };
      securityBoundaries: string[];
    }>('/api/settings/status'),

  reindexWorkspace: (workspaceId: string) =>
    request<{ reindexed: number; providerStatus: AIProviderStatus }>(`/api/settings/reindex/${workspaceId}`, {
      method: 'POST',
    }),

  runEvaluation: (workspaceId: string) =>
    request<EvaluationSuiteReport>('/api/evaluation/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId }),
    }),
};
