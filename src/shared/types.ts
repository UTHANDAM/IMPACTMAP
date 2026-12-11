export type ClaimType =
  | 'requirement'
  | 'technical_decision'
  | 'constraint'
  | 'assumption'
  | 'api_contract'
  | 'data_model'
  | 'security_requirement'
  | 'performance_requirement'
  | 'dependency'
  | 'test_requirement'
  | 'risk'
  | 'operational_procedure';

export type VerificationStatus =
  | 'pending'
  | 'verified'
  | 'rejected'
  | 'needs_verification'
  | 'investigating';

export type EvidenceStatus =
  | 'verified_evidence'
  | 'ai_extracted'
  | 'user_confirmed'
  | 'insufficient_evidence';

export type RelationshipType =
  | 'depends_on'
  | 'implements'
  | 'contradicts'
  | 'validates'
  | 'references'
  | 'supersedes'
  | 'affects'
  | 'derived_from'
  | 'related_to';

export type RelationshipOrigin =
  | 'explicitly_documented'
  | 'ai_inferred'
  | 'human_confirmed';

export type ImpactClassification =
  | 'confirmed_conflict'
  | 'potential_impact'
  | 'outdated_reference'
  | 'missing_validation'
  | 'insufficient_evidence';

export type DocumentProcessingStatus =
  | 'processed'
  | 'ocr_required'
  | 'failed'
  | 'processing';

export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

export interface Workspace {
  id: string;
  name: string;
  description: string;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceStats {
  workspaceId: string;
  documentCount: number;
  versionCount: number;
  chunkCount: number;
  claimCount: number;
  verifiedClaimCount: number;
  relationshipCount: number;
  changeEventCount: number;
  impactFindingCount: number;
  confirmedConflictCount: number;
  potentialImpactCount: number;
  pendingReviewCount: number;
}

export interface DocumentRecord {
  id: string;
  workspaceId: string;
  title: string;
  filename: string;
  mimeType: string;
  fileExtension: string;
  docCategory: string;
  currentVersionId: string | null;
  currentVersionNumber: number;
  isSample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentVersion {
  id: string;
  documentId: string;
  workspaceId: string;
  versionNumber: number;
  versionLabel: string;
  fileHash: string;
  textHash: string;
  byteSize: number;
  pageCount: number;
  processingStatus: DocumentProcessingStatus;
  processingNotes: string | null;
  rawText: string;
  extractedSummary: string | null;
  createdAt: string;
}

export interface DocumentChunk {
  id: string;
  workspaceId: string;
  documentId: string;
  versionId: string;
  chunkIndex: number;
  pageNumber: number;
  sectionTitle: string;
  content: string;
  startOffset: number;
  endOffset: number;
  tokenEstimate: number;
  embeddingModel: string;
  createdAt: string;
}

export interface Claim {
  id: string;
  workspaceId: string;
  documentId: string;
  versionId: string;
  documentTitle?: string;
  versionNumber?: number;
  claimCode: string;
  claimText: string;
  claimType: ClaimType;
  pageNumber: number;
  sectionTitle: string;
  supportingQuotation: string;
  extractionMethod: 'ai_structured' | 'deterministic_rule' | 'manual';
  confidence: number;
  verificationStatus: VerificationStatus;
  reviewerNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Evidence {
  id: string;
  workspaceId: string;
  claimId: string | null;
  documentId: string;
  versionId: string;
  chunkId: string | null;
  documentTitle?: string;
  versionNumber?: number;
  pageNumber: number;
  sectionTitle: string;
  exactText: string;
  evidenceStatus: EvidenceStatus;
  createdAt: string;
}

export interface Relationship {
  id: string;
  workspaceId: string;
  sourceClaimId: string;
  targetClaimId: string;
  sourceClaimCode?: string;
  sourceClaimText?: string;
  targetClaimCode?: string;
  targetClaimText?: string;
  sourceDocumentTitle?: string;
  targetDocumentTitle?: string;
  relationshipType: RelationshipType;
  origin: RelationshipOrigin;
  confidence: number;
  provenanceNote: string;
  evidenceId: string | null;
  verificationStatus: VerificationStatus;
  createdAt: string;
}

export interface NumericDelta {
  beforeRaw: string;
  afterRaw: string;
  beforeValue: number;
  afterValue: number;
  unit: string;
  context: string;
}

export interface ChangeEvent {
  id: string;
  workspaceId: string;
  documentId: string;
  documentTitle?: string;
  fromVersionId: string;
  toVersionId: string;
  fromVersionNumber?: number;
  toVersionNumber?: number;
  changeCategory:
    | 'numeric_change'
    | 'constraint_change'
    | 'added_requirement'
    | 'removed_requirement'
    | 'modified_requirement'
    | 'api_contract_change'
    | 'reworded_passage'
    | 'structural_change';
  severity: 'high' | 'medium' | 'low';
  sectionTitle: string;
  oldText: string;
  newText: string;
  numericDelta: NumericDelta | null;
  semanticSummary: string;
  affectedClaimId: string | null;
  verificationStatus: VerificationStatus;
  createdAt: string;
}

export interface ImpactFinding {
  id: string;
  workspaceId: string;
  changeEventId: string;
  classification: ImpactClassification;
  title: string;
  description: string;
  triggeringChangeText: string;
  affectedClaimId: string | null;
  affectedClaimCode?: string;
  affectedClaimText?: string;
  affectedDocumentId: string | null;
  affectedDocumentTitle?: string;
  relationshipPath: string[];
  supportingEvidenceId: string | null;
  supportingEvidenceText?: string;
  supportingEvidenceLocation?: string;
  reasonForFlagging: string;
  confidence: number;
  uncertaintyNote: string;
  recommendedAction: string;
  reviewStatus: VerificationStatus;
  reviewerComment: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Review {
  id: string;
  workspaceId: string;
  targetType: 'claim' | 'relationship' | 'change_event' | 'impact_finding';
  targetId: string;
  action: 'confirm' | 'reject' | 'edit' | 'investigate' | 'needs_verification';
  comment: string;
  reviewerName: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  workspaceId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatCitation {
  documentId: string;
  documentTitle: string;
  versionId: string;
  versionNumber: number;
  chunkId: string;
  pageNumber: number;
  sectionTitle: string;
  exactQuote: string;
  claimId?: string;
  claimCode?: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  workspaceId: string;
  role: 'user' | 'assistant';
  content: string;
  citations: ChatCitation[];
  referencedClaimIds: string[];
  abstained: boolean;
  uncertaintyNote: string | null;
  createdAt: string;
}

export interface DiffLine {
  type: 'added' | 'removed' | 'unchanged';
  lineNumberOld: number | null;
  lineNumberNew: number | null;
  text: string;
}

export interface VersionComparisonResult {
  documentId: string;
  documentTitle: string;
  fromVersion: DocumentVersion;
  toVersion: DocumentVersion;
  lines: DiffLine[];
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  numericDeltas: NumericDelta[];
  changeEvents: ChangeEvent[];
  historicalClaimsFrom: Claim[];
  historicalClaimsTo: Claim[];
}

export interface AIProviderStatus {
  activeProvider: 'gemini' | 'ollama' | 'deterministic';
  geminiConfigured: boolean;
  geminiModel: string;
  embeddingModel: string;
  ollamaUrl: string | null;
  lastError: string | null;
  callsMade: number;
  fallbackActive: boolean;
}

export interface EvaluationMetricResult {
  testName: string;
  category: string;
  passed: boolean;
  score: number;
  details: string;
  latencyMs: number;
}

export interface EvaluationSuiteReport {
  runAt: string;
  totalTests: number;
  passedTests: number;
  metrics: {
    extractionSuccessRate: number;
    retrievalRecallAt5: number;
    citationPrecision: number;
    changeDetectionF1: number;
    impactFindingRecall: number;
    falsePositiveRate: number;
    abstentionAccuracy: number;
    avgLatencyMs: number;
    peakRssMb: number;
    heapUsedMb: number;
  };
  results: EvaluationMetricResult[];
}

export type RealtimePipelineStage =
  | 'validating'
  | 'hashing'
  | 'extracting'
  | 'chunking'
  | 'embedding'
  | 'extracting_claims'
  | 'diffing'
  | 'completed'
  | 'duplicate'
  | 'ocr_required'
  | 'error';

export interface WorkspaceRealtimeEvent {
  id: string;
  workspaceId: string;
  type: 'connected' | 'pipeline_progress' | 'workspace_updated';
  timestamp: string;
  payload: {
    stage?: RealtimePipelineStage;
    filename?: string;
    documentId?: string;
    versionLabel?: string;
    progressPct?: number;
    message: string;
    reason?: string;
  };
}

