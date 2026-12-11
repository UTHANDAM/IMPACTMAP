import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Claim, RelationshipType } from '../../shared/types';
import { runImpactAnalysisForChange } from '../intelligence/impactEngine';
import { createConversation, createWorkspace, ingestDocument, listClaims } from '../services/knowledgeService';

export const SAMPLE_ENGINEERING_DOCS_V1 = [
  {
    filename: '01-product-requirements.md',
    title: 'Product Requirements Document',
    docCategory: 'requirements',
    content: `# Product Requirements Document

## 1. Concurrency & Throughput
- REQ-01: The application must support 100 concurrent users with p95 response latency under 250ms.
- REQ-02: Uploaded engineering documents up to 15 MB must be parsed and indexed within 5 seconds.

## 2. Authentication & Session Lifecycle
- REQ-03: Authentication tokens expire after 24 hours of issuance, requiring re-authentication upon expiry.
- REQ-04: Workspaces must enforce strict logical data isolation so documents and claims never leak across workspaces.
`,
  },
  {
    filename: '02-system-architecture.md',
    title: 'System Architecture Document',
    docCategory: 'architecture',
    content: `# System Architecture Document

## 1. Compute & Connection Topology
- ARCH-01: The backend runs as a single-node Express TypeScript service with an in-process SQLite connection pool capped at max_connections = 50.
- ARCH-02: Authentication uses stateless HMAC-SHA256 JWT tokens cached in memory for rapid verification without database roundtrips.
- ARCH-03: Public API ingress enforces a global rate limiter of 120 req/min per client IP.
`,
  },
  {
    filename: '03-api-specification.md',
    title: 'API Specification',
    docCategory: 'api_spec',
    content: `# API Specification

## 1. Authentication Endpoints
- API-01: POST /api/v1/auth/login returns a bearer token with ttl_seconds = 86400 (24 hours) and user role claims.

## 2. Knowledge Workspace Endpoints
- API-02: GET /api/v1/workspace/sync uses short polling every 5 seconds to refresh active workspace state for up to 100 connected clients.
- API-03: POST /api/v1/documents/upload accepts multipart PDF, DOCX, TXT, or Markdown files up to 15 MB.
`,
  },
  {
    filename: '04-database-schema.md',
    title: 'Database Schema Specification',
    docCategory: 'database_schema',
    content: `# Database Schema Specification

## 1. Persistence & Concurrency Constraints
- DB-01: Persistent knowledge state is stored in SQLite WAL mode with foreign keys enabled and composite workspace_id indexes.
- DB-02: SQLite single-writer lock semantics impose an operational ceiling of approximately 150 concurrent write transactions per second before lock contention occurs.
- DB-03: The sessions table stores token_hash and expires_at indexed for cleanup jobs.
`,
  },
  {
    filename: '05-security-requirements.md',
    title: 'Security Requirements',
    docCategory: 'security',
    content: `# Security Requirements

## 1. Session & Untrusted Content Controls
- SEC-01: Authentication tokens must not exceed the approved session lifetime policy of 24 hours without explicit security sign-off.
- SEC-02: All uploaded document text must be isolated inside untrusted data delimiters to prevent prompt injection overrides.
- SEC-03: File uploads must sanitize filenames and enforce workspace ownership checks on every query.
`,
  },
  {
    filename: '06-testing-strategy.md',
    title: 'Testing Strategy & QA Plan',
    docCategory: 'testing',
    content: `# Testing Strategy & QA Plan

## 1. Load & Performance Verification
- LT-01: Load test suite LT-01 must verify 100 concurrent users sustained for 15 minutes with p95 latency under 250ms.

## 2. Security & Regression Verification
- SEC-04: Automated auth suite SEC-04 must assert that issued tokens remain valid for 24 hours and reject expired tokens at 24h + 1s.
- QA-01: Workspace isolation integration tests must assert zero cross-workspace claim retrieval.
`,
  },
  {
    filename: '07-deployment-manual.md',
    title: 'Deployment & Operations Manual',
    docCategory: 'operations',
    content: `# Deployment & Operations Manual

## 1. Runtime Footprint
- OPS-01: Production service deploys on a single 1 vCPU / 2 GB RAM container with zero horizontal autoscaling configured.
- OPS-02: Health checks poll /api/health every 30 seconds and restart the container after 3 consecutive failures.
`,
  },
];

export const SAMPLE_PRD_V2_TEXT = `# Product Requirements Document

## 1. Concurrency & Throughput
- REQ-01: The application must support 1,000 concurrent users with p95 response latency under 200ms.
- REQ-02: Uploaded engineering documents up to 15 MB must be parsed and indexed within 5 seconds.

## 2. Authentication & Session Lifecycle
- REQ-03: Authentication tokens expire after 30 minutes of issuance, requiring refresh or re-authentication upon expiry.
- REQ-04: Workspaces must enforce strict logical data isolation so documents and claims never leak across workspaces.

## 3. Real-Time Collaboration
- REQ-05: Active workspace reviewers must receive live change notifications over WebSocket within 2 seconds.
`;

export async function seedEngineeringKnowledgeBase(db: DatabaseSync): Promise<{
  workspaceId: string;
  alreadyExisted: boolean;
}> {
  const existing = db
    .prepare(`SELECT id FROM workspaces WHERE name = 'Engineering Knowledge Base' AND is_sample = 1 LIMIT 1`)
    .get() as { id: string } | undefined;

  if (existing) {
    return { workspaceId: existing.id, alreadyExisted: true };
  }

  const ws = createWorkspace(db, {
    name: 'Engineering Knowledge Base',
    description:
      'Sample software engineering workspace demonstrating cross-document traceability across PRD, Architecture, API, Database, Security, Testing, and Deployment specs.',
    isSample: true,
  });

  const docIdsByFilename = new Map<string, string>();
  for (const doc of SAMPLE_ENGINEERING_DOCS_V1) {
    const res = await ingestDocument({
      db,
      workspaceId: ws.id,
      title: doc.title,
      filename: doc.filename,
      mimeType: 'text/markdown',
      buffer: Buffer.from(doc.content, 'utf8'),
      docCategory: doc.docCategory,
      versionLabel: 'v1.0',
      isSample: true,
      skipRemoteAi: true, // Keep initial bootstrap instant and deterministic
    });
    docIdsByFilename.set(doc.filename, res.document.id);
  }

  // Wire explicitly documented cross-document knowledge relationships
  const claims = listClaims(db, ws.id, { onlyCurrentVersions: true });
  const findClaim = (prefix: string): Claim | undefined =>
    claims.find((c) => c.claimText.includes(prefix) || c.supportingQuotation.includes(prefix));

  const req01 = findClaim('REQ-01');
  const req03 = findClaim('REQ-03');
  const arch01 = findClaim('ARCH-01');
  const arch03 = findClaim('ARCH-03');
  const api01 = findClaim('API-01');
  const api02 = findClaim('API-02');
  const db02 = findClaim('DB-02');
  const sec01 = findClaim('SEC-01');
  const lt01 = findClaim('LT-01');
  const sec04 = findClaim('SEC-04');
  const ops01 = findClaim('OPS-01');

  const explicitEdges: Array<{
    source: Claim | undefined;
    target: Claim | undefined;
    type: RelationshipType;
    note: string;
  }> = [
    {
      source: arch01,
      target: req01,
      type: 'implements',
      note: 'System Architecture (§1) sizes Express + SQLite pool (max_connections = 50) for REQ-01 baseline.',
    },
    {
      source: db02,
      target: arch01,
      type: 'depends_on',
      note: 'SQLite single-writer lock ceiling (~150 write tx/sec) constrains ARCH-01 concurrency.',
    },
    {
      source: api02,
      target: req01,
      type: 'implements',
      note: 'API polling endpoint /api/v1/workspace/sync is dimensioned for REQ-01 concurrent client count.',
    },
    {
      source: arch03,
      target: api02,
      type: 'affects',
      note: 'Global rate limit (120 req/min) directly bounds polling frequency under high concurrency.',
    },
    {
      source: lt01,
      target: req01,
      type: 'validates',
      note: 'Load test suite LT-01 explicitly validates REQ-01 concurrency and p95 latency.',
    },
    {
      source: ops01,
      target: req01,
      type: 'depends_on',
      note: 'Deployment topology (1 vCPU / 2 GB RAM, no autoscaling) assumes REQ-01 baseline load.',
    },
    {
      source: api01,
      target: req03,
      type: 'implements',
      note: 'Login endpoint returns ttl_seconds = 86400 implementing REQ-03.',
    },
    {
      source: sec01,
      target: req03,
      type: 'related_to',
      note: 'Security policy SEC-01 governs maximum token lifetime defined in REQ-03.',
    },
    {
      source: sec04,
      target: req03,
      type: 'validates',
      note: 'Automated security test SEC-04 asserts token expiry behavior from REQ-03.',
    },
  ];

  const now = new Date().toISOString();
  for (const edge of explicitEdges) {
    if (!edge.source || !edge.target) continue;
    const exists = db
      .prepare('SELECT id FROM relationships WHERE workspace_id = ? AND source_claim_id = ? AND target_claim_id = ?')
      .get(ws.id, edge.source.id, edge.target.id);
    if (!exists) {
      db.prepare(
        `
        INSERT INTO relationships (
          id, workspace_id, source_claim_id, target_claim_id, relationship_type,
          origin, confidence, provenance_note, evidence_id, verification_status, created_at
        ) VALUES (?, ?, ?, ?, ?, 'explicitly_documented', 0.96, ?, NULL, 'verified', ?)
      `
      ).run(`rel-${crypto.randomUUID().slice(0, 8)}`, ws.id, edge.source.id, edge.target.id, edge.type, edge.note, now);
    }
  }

  createConversation(db, ws.id, 'Architecture & Concurrency Investigation');

  return { workspaceId: ws.id, alreadyExisted: false };
}

export async function uploadSamplePrdV2(db: DatabaseSync, workspaceId: string) {
  const prdDoc = db
    .prepare(`SELECT id FROM documents WHERE workspace_id = ? AND filename = '01-product-requirements.md' LIMIT 1`)
    .get(workspaceId) as { id: string } | undefined;

  if (!prdDoc) {
    throw new Error('Sample Product Requirements Document not found in this workspace.');
  }

  const ingestRes = await ingestDocument({
    db,
    workspaceId,
    targetDocumentId: prdDoc.id,
    filename: '01-product-requirements-v2.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(SAMPLE_PRD_V2_TEXT, 'utf8'),
    versionLabel: 'v2.0',
    isSample: true,
    skipRemoteAi: true,
  });

  // Automatically trigger impact analysis on high/medium detected changes
  const createdFindings = [];
  for (const ch of ingestRes.changesDetected) {
    if (ch.severity === 'high' || ch.severity === 'medium') {
      const findings = runImpactAnalysisForChange({
        db,
        workspaceId,
        changeEventId: ch.id,
      });
      createdFindings.push(...findings);
    }
  }

  return {
    ...ingestRes,
    impactFindingsGenerated: createdFindings.length,
  };
}
