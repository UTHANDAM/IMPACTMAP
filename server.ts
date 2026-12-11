import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { aiProvider } from './src/server/ai/provider';
import { seedEngineeringKnowledgeBase, uploadSamplePrdV2 } from './src/server/data/sampleWorkspace';
import { getDb } from './src/server/db/database';
import { computeLocalEmbedding } from './src/server/intelligence/embeddings';
import { getWorkspaceRelationships } from './src/server/intelligence/graphEngine';
import { getImpactFindingsByIds, runImpactAnalysisForChange } from './src/server/intelligence/impactEngine';
import {
  applyReviewAction,
  askWorkspaceQuestion,
  buildWorkspaceReportMarkdown,
  compareDocumentVersions,
  createConversation,
  createWorkspace,
  deleteWorkspace,
  getEvidenceForClaim,
  getWorkspaceStats,
  ingestDocument,
  listChangeEvents,
  listClaims,
  listConversations,
  listDocumentChunks,
  listDocumentVersions,
  listDocuments,
  listMessages,
  listReviews,
  listWorkspaces,
  renameWorkspace,
  runEvaluationSuite,
} from './src/server/services/knowledgeService';
import { realtimeBus } from './src/server/services/realtimeBus';

dotenv.config();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB
    files: 10,
  },
});

function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<void> | void) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export async function createAppServer() {
  const db = getDb();

  // Bootstrap initial sample workspace on first launch if no workspaces exist
  const existingWorkspaces = listWorkspaces(db);
  if (existingWorkspaces.length === 0) {
    await seedEngineeringKnowledgeBase(db);
  }

  const app = express();
  app.use(express.json({ limit: '4mb' }));

  // Health & system status
  app.get(
    '/api/health',
    asyncRoute((_req, res) => {
      const mem = process.memoryUsage();
      res.json({
        ok: true,
        service: 'IMPACTMAP',
        uptimeSeconds: Math.round(process.uptime()),
        memoryRssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
        heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
      });
    })
  );

  // Global overview metrics across all workspaces + active workspace details
  app.get(
    '/api/overview',
    asyncRoute((req, res) => {
      const workspaceId = typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined;
      const workspaces = listWorkspaces(db);
      const activeWs = workspaces.find((w) => w.id === workspaceId) ?? workspaces[0] ?? null;

      const globalCounts = {
        totalWorkspaces: workspaces.length,
        totalDocuments: (db.prepare('SELECT COUNT(*) as c FROM documents').get() as { c: number }).c,
        totalVersions: (db.prepare('SELECT COUNT(*) as c FROM document_versions').get() as { c: number }).c,
        totalClaims: (db.prepare('SELECT COUNT(*) as c FROM claims').get() as { c: number }).c,
        verifiedClaims: (db.prepare(`SELECT COUNT(*) as c FROM claims WHERE verification_status = 'verified'`).get() as { c: number }).c,
        totalRelationships: (db.prepare('SELECT COUNT(*) as c FROM relationships').get() as { c: number }).c,
        totalChanges: (db.prepare('SELECT COUNT(*) as c FROM change_events').get() as { c: number }).c,
        potentialImpacts: (
          db.prepare(`SELECT COUNT(*) as c FROM impact_findings WHERE classification = 'potential_impact'`).get() as { c: number }
        ).c,
        confirmedConflicts: (
          db.prepare(`SELECT COUNT(*) as c FROM impact_findings WHERE classification = 'confirmed_conflict'`).get() as { c: number }
        ).c,
        pendingReviews:
          (db.prepare(`SELECT COUNT(*) as c FROM claims WHERE verification_status = 'pending'`).get() as { c: number }).c +
          (db.prepare(`SELECT COUNT(*) as c FROM relationships WHERE verification_status = 'pending'`).get() as { c: number }).c +
          (db.prepare(`SELECT COUNT(*) as c FROM impact_findings WHERE review_status = 'pending'`).get() as { c: number }).c,
      };

      const activeStats = activeWs ? getWorkspaceStats(db, activeWs.id) : null;
      const recentChanges = activeWs ? listChangeEvents(db, activeWs.id).slice(0, 6) : [];
      const recentFindings = activeWs ? getImpactFindingsByIds(db, activeWs.id).slice(0, 6) : [];
      const recentReviews = activeWs ? listReviews(db, activeWs.id).slice(0, 8) : [];

      res.json({
        globalCounts,
        activeWorkspace: activeWs,
        activeStats,
        recentChanges,
        recentFindings,
        recentReviews,
        providerStatus: aiProvider.getStatus(),
      });
    })
  );

  // Workspaces CRUD
  app.get(
    '/api/workspaces',
    asyncRoute((_req, res) => {
      const workspaces = listWorkspaces(db);
      const withStats = workspaces.map((w) => ({
        ...w,
        stats: getWorkspaceStats(db, w.id),
      }));
      res.json({ workspaces: withStats });
    })
  );

  app.post(
    '/api/workspaces',
    asyncRoute((req, res) => {
      const { name, description } = req.body as { name?: string; description?: string };
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Workspace name is required.' });
        return;
      }
      const ws = createWorkspace(db, { name, description });
      res.status(201).json({ workspace: { ...ws, stats: getWorkspaceStats(db, ws.id) } });
    })
  );

  app.patch(
    '/api/workspaces/:id',
    asyncRoute((req, res) => {
      const { name, description } = req.body as { name?: string; description?: string };
      if (!name || typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Workspace name is required.' });
        return;
      }
      const ws = renameWorkspace(db, req.params.id, name, description);
      res.json({ workspace: { ...ws, stats: getWorkspaceStats(db, ws.id) } });
    })
  );

  app.delete(
    '/api/workspaces/:id',
    asyncRoute((req, res) => {
      deleteWorkspace(db, req.params.id);
      res.json({ deleted: true });
    })
  );

  // Real-time workspace SSE event stream
  app.get(
    '/api/workspaces/:id/events',
    asyncRoute((req, res) => {
      const workspaceId = req.params.id;
      const ws = db.prepare('SELECT id, name FROM workspaces WHERE id = ?').get(workspaceId) as
        | { id: string; name: string }
        | undefined;
      if (!ws) {
        res.status(404).json({ error: 'Workspace not found.' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const connectedPayload = {
        id: `evt-connect-${Date.now()}`,
        workspaceId,
        type: 'connected',
        timestamp: new Date().toISOString(),
        payload: { message: `Subscribed to real-time updates for ${ws.name}.` },
      };
      res.write(`data: ${JSON.stringify(connectedPayload)}\n\n`);

      const unsubscribe = realtimeBus.subscribe(workspaceId, (event) => {
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      });

      const keepalive = setInterval(() => {
        res.write(`:keepalive\n\n`);
      }, 20000);

      req.on('close', () => {
        clearInterval(keepalive);
        unsubscribe();
      });
    })
  );

  // Sample Demo Seed & PRD v2 Trigger
  app.post(
    '/api/demo/seed',
    asyncRoute(async (_req, res) => {
      const result = await seedEngineeringKnowledgeBase(db);
      res.json(result);
    })
  );

  app.post(
    '/api/workspaces/:id/demo-upload-v2',
    asyncRoute(async (req, res) => {
      const result = await uploadSamplePrdV2(db, req.params.id);
      realtimeBus.emit({
        workspaceId: req.params.id,
        type: 'workspace_updated',
        payload: {
          documentId: result.document.id,
          versionLabel: result.version.versionLabel,
          reason: 'demo_v2_uploaded',
          message: `PRD v2 ingested with ${result.impactFindingsGenerated} impact finding(s).`,
        },
      });
      res.json(result);
    })
  );

  // Documents & Versions
  app.get(
    '/api/workspaces/:id/documents',
    asyncRoute((req, res) => {
      const documents = listDocuments(db, req.params.id);
      res.json({ documents });
    })
  );

  app.post(
    '/api/workspaces/:id/documents/upload',
    upload.array('files', 10),
    asyncRoute(async (req, res) => {
      const files = (req.files as Express.Multer.File[]) || [];
      if (files.length === 0) {
        res.status(400).json({ error: 'No files provided.' });
        return;
      }
      const docCategory = typeof req.body.docCategory === 'string' ? req.body.docCategory : undefined;
      const results = [];
      for (const file of files) {
        const ingested = await ingestDocument({
          db,
          workspaceId: req.params.id,
          filename: file.originalname,
          mimeType: file.mimetype,
          buffer: file.buffer,
          docCategory,
        });
        results.push(ingested);
      }
      res.status(201).json({ results });
    })
  );

  app.post(
    '/api/workspaces/:id/documents/text',
    asyncRoute(async (req, res) => {
      const { title, filename, content, docCategory } = req.body as {
        title?: string;
        filename?: string;
        content?: string;
        docCategory?: string;
      };
      if (!content || typeof content !== 'string' || !content.trim()) {
        res.status(400).json({ error: 'Document content is required.' });
        return;
      }
      const finalFilename = filename?.trim() || `${(title || 'document').toLowerCase().replace(/\s+/g, '-')}.md`;
      const ingested = await ingestDocument({
        db,
        workspaceId: req.params.id,
        title,
        filename: finalFilename,
        mimeType: 'text/markdown',
        buffer: Buffer.from(content, 'utf8'),
        docCategory,
      });
      res.status(201).json(ingested);
    })
  );

  app.post(
    '/api/workspaces/:id/documents/:docId/versions',
    upload.single('file'),
    asyncRoute(async (req, res) => {
      const file = req.file as Express.Multer.File | undefined;
      const rawContent = typeof req.body.content === 'string' ? req.body.content : undefined;
      const versionLabel = typeof req.body.versionLabel === 'string' ? req.body.versionLabel : undefined;

      if (!file && (!rawContent || !rawContent.trim())) {
        res.status(400).json({ error: 'Provide either a file or updated text content for the new version.' });
        return;
      }

      const buffer = file ? file.buffer : Buffer.from(rawContent!, 'utf8');
      const filename = file ? file.originalname : `revision-${Date.now()}.md`;
      const mimeType = file ? file.mimetype : 'text/markdown';

      const ingested = await ingestDocument({
        db,
        workspaceId: req.params.id,
        targetDocumentId: req.params.docId,
        filename,
        mimeType,
        buffer,
        versionLabel,
      });
      res.status(201).json(ingested);
    })
  );

  app.get(
    '/api/workspaces/:id/documents/:docId/versions',
    asyncRoute((req, res) => {
      const versions = listDocumentVersions(db, req.params.id, req.params.docId);
      res.json({ versions });
    })
  );

  app.get(
    '/api/workspaces/:id/documents/:docId/versions/:verId/details',
    asyncRoute((req, res) => {
      const versions = listDocumentVersions(db, req.params.id, req.params.docId);
      const version = versions.find((v) => v.id === req.params.verId);
      if (!version) {
        res.status(404).json({ error: 'Document version not found in workspace.' });
        return;
      }
      const chunks = listDocumentChunks(db, req.params.id, version.id);
      const claims = listClaims(db, req.params.id, { versionId: version.id });
      res.json({ version, chunks, claims });
    })
  );

  // Claims & Evidence
  app.get(
    '/api/workspaces/:id/claims',
    asyncRoute((req, res) => {
      const claims = listClaims(db, req.params.id, {
        documentId: typeof req.query.documentId === 'string' ? req.query.documentId : undefined,
        versionId: typeof req.query.versionId === 'string' ? req.query.versionId : undefined,
        claimType: typeof req.query.claimType === 'string' ? req.query.claimType : undefined,
        verificationStatus: typeof req.query.verificationStatus === 'string' ? req.query.verificationStatus : undefined,
        onlyCurrentVersions: req.query.includeHistorical !== 'true',
      });
      res.json({ claims });
    })
  );

  app.get(
    '/api/workspaces/:id/claims/:claimId/evidence',
    asyncRoute((req, res) => {
      const data = getEvidenceForClaim(db, req.params.id, req.params.claimId);
      res.json(data);
    })
  );

  app.get(
    '/api/workspaces/:id/chunks/:chunkId',
    asyncRoute((req, res) => {
      const row = db
        .prepare(
          `
        SELECT c.*, d.title as document_title, v.version_number, v.raw_text
        FROM document_chunks c
        JOIN documents d ON d.id = c.document_id
        JOIN document_versions v ON v.id = c.version_id
        WHERE c.id = ? AND c.workspace_id = ?
      `
        )
        .get(req.params.chunkId, req.params.id) as
        | {
            id: string;
            document_id: string;
            document_title: string;
            version_id: string;
            version_number: number;
            page_number: number;
            section_title: string;
            content: string;
            raw_text: string;
          }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Evidence chunk not found in workspace.' });
        return;
      }
      res.json({
        chunkId: row.id,
        documentId: row.document_id,
        documentTitle: row.document_title,
        versionId: row.version_id,
        versionNumber: row.version_number,
        pageNumber: row.page_number,
        sectionTitle: row.section_title,
        content: row.content,
        documentExcerpt: row.raw_text.slice(0, 3000),
      });
    })
  );

  // Knowledge Dependency Graph
  app.get(
    '/api/workspaces/:id/graph',
    asyncRoute((req, res) => {
      const claims = listClaims(db, req.params.id, { onlyCurrentVersions: true });
      const relationships = getWorkspaceRelationships(db, req.params.id);
      const documents = listDocuments(db, req.params.id);
      res.json({ claims, relationships, documents });
    })
  );

  app.post(
    '/api/workspaces/:id/relationships',
    asyncRoute((req, res) => {
      const { sourceClaimId, targetClaimId, relationshipType, provenanceNote } = req.body as {
        sourceClaimId?: string;
        targetClaimId?: string;
        relationshipType?: string;
        provenanceNote?: string;
      };
      if (!sourceClaimId || !targetClaimId || !relationshipType) {
        res.status(400).json({ error: 'sourceClaimId, targetClaimId, and relationshipType are required.' });
        return;
      }
      if (sourceClaimId === targetClaimId) {
        res.status(400).json({ error: 'Source and target claims must be distinct.' });
        return;
      }
      const id = `rel-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `
        INSERT INTO relationships (
          id, workspace_id, source_claim_id, target_claim_id, relationship_type,
          origin, confidence, provenance_note, evidence_id, verification_status, created_at
        ) VALUES (?, ?, ?, ?, ?, 'human_confirmed', 1.0, ?, NULL, 'verified', ?)
      `
      ).run(
        id,
        req.params.id,
        sourceClaimId,
        targetClaimId,
        relationshipType,
        (provenanceNote || 'Manually linked by engineer').trim(),
        now
      );
      const rel = getWorkspaceRelationships(db, req.params.id).find((r) => r.id === id);
      realtimeBus.emit({
        workspaceId: req.params.id,
        type: 'workspace_updated',
        payload: {
          reason: 'relationship_created',
          message: `Added ${relationshipType.replace(/_/g, ' ')} link in knowledge graph.`,
        },
      });
      res.status(201).json({ relationship: rel });
    })
  );

  // Version Comparison & Change Detection
  app.get(
    '/api/workspaces/:id/compare',
    asyncRoute((req, res) => {
      const documentId = typeof req.query.documentId === 'string' ? req.query.documentId : '';
      const fromVersionId = typeof req.query.fromVersionId === 'string' ? req.query.fromVersionId : '';
      const toVersionId = typeof req.query.toVersionId === 'string' ? req.query.toVersionId : '';

      if (!documentId || !fromVersionId || !toVersionId) {
        res.status(400).json({ error: 'documentId, fromVersionId, and toVersionId are required.' });
        return;
      }

      const comparison = compareDocumentVersions({
        db,
        workspaceId: req.params.id,
        documentId,
        fromVersionId,
        toVersionId,
      });
      res.json(comparison);
    })
  );

  app.get(
    '/api/workspaces/:id/changes',
    asyncRoute((req, res) => {
      const documentId = typeof req.query.documentId === 'string' ? req.query.documentId : undefined;
      const changes = listChangeEvents(db, req.params.id, documentId);
      res.json({ changes });
    })
  );

  // Change Impact Analysis
  app.post(
    '/api/workspaces/:id/changes/:changeId/analyze',
    asyncRoute((req, res) => {
      const findings = runImpactAnalysisForChange({
        db,
        workspaceId: req.params.id,
        changeEventId: req.params.changeId,
      });
      realtimeBus.emit({
        workspaceId: req.params.id,
        type: 'workspace_updated',
        payload: {
          reason: 'impact_analyzed',
          message: `Impact analysis produced ${findings.length} finding(s) for review.`,
        },
      });
      res.json({ findings });
    })
  );

  app.get(
    '/api/workspaces/:id/impacts',
    asyncRoute((req, res) => {
      const findings = getImpactFindingsByIds(db, req.params.id);
      res.json({ findings });
    })
  );

  // Human Review Center
  app.get(
    '/api/workspaces/:id/reviews',
    asyncRoute((req, res) => {
      const claims = listClaims(db, req.params.id, { onlyCurrentVersions: true });
      const relationships = getWorkspaceRelationships(db, req.params.id);
      const changes = listChangeEvents(db, req.params.id);
      const findings = getImpactFindingsByIds(db, req.params.id);
      const history = listReviews(db, req.params.id);
      res.json({ claims, relationships, changes, findings, history });
    })
  );

  app.post(
    '/api/workspaces/:id/reviews',
    asyncRoute((req, res) => {
      const { targetType, targetId, action, comment, editedText } = req.body as {
        targetType?: 'claim' | 'relationship' | 'change_event' | 'impact_finding';
        targetId?: string;
        action?: 'confirm' | 'reject' | 'edit' | 'investigate' | 'needs_verification';
        comment?: string;
        editedText?: string;
      };
      if (!targetType || !targetId || !action) {
        res.status(400).json({ error: 'targetType, targetId, and action are required.' });
        return;
      }
      const review = applyReviewAction({
        db,
        workspaceId: req.params.id,
        targetType,
        targetId,
        action,
        comment,
        editedText,
      });
      res.status(201).json({ review });
    })
  );

  // Evidence-Backed Document Chat
  app.get(
    '/api/workspaces/:id/conversations',
    asyncRoute((req, res) => {
      const conversations = listConversations(db, req.params.id);
      res.json({ conversations });
    })
  );

  app.post(
    '/api/workspaces/:id/conversations',
    asyncRoute((req, res) => {
      const { title } = req.body as { title?: string };
      const conversation = createConversation(db, req.params.id, title);
      res.status(201).json({ conversation });
    })
  );

  app.get(
    '/api/workspaces/:id/conversations/:convId/messages',
    asyncRoute((req, res) => {
      const messages = listMessages(db, req.params.id, req.params.convId);
      res.json({ messages });
    })
  );

  app.post(
    '/api/workspaces/:id/conversations/:convId/ask',
    asyncRoute(async (req, res) => {
      const { question, documentId, versionId } = req.body as {
        question?: string;
        documentId?: string;
        versionId?: string;
      };
      if (!question || !question.trim()) {
        res.status(400).json({ error: 'Question cannot be empty.' });
        return;
      }
      const result = await askWorkspaceQuestion({
        db,
        workspaceId: req.params.id,
        conversationId: req.params.convId,
        question,
        documentId,
        versionId,
      });
      res.json(result);
    })
  );

  // Reports
  app.get(
    '/api/workspaces/:id/report',
    asyncRoute((req, res) => {
      const format = req.query.format === 'markdown' ? 'markdown' : 'json';
      const report = buildWorkspaceReportMarkdown(db, req.params.id);
      if (format === 'markdown') {
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="impactmap-report-${req.params.id}.md"`);
        res.send(report.markdown);
        return;
      }
      res.json(report);
    })
  );

  // Settings, Re-indexing & Live Evaluation Suite
  app.get(
    '/api/settings/status',
    asyncRoute((_req, res) => {
      const mem = process.memoryUsage();
      res.json({
        providerStatus: aiProvider.getStatus(),
        runtime: {
          nodeVersion: process.version,
          platform: process.platform,
          rssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
          heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
          heapTotalMb: Number((mem.heapTotal / 1024 / 1024).toFixed(1)),
          ramBudgetMb: 8192,
        },
        securityBoundaries: [
          'Untrusted document text wrapped in strict delimiter tags before AI calls',
          'Verbatim quotation verification prevents fabricated citations',
          'All SQLite queries parameterized and scoped by workspace_id',
          'Uploaded filenames sanitized; max 15 MB; zero shell execution',
          'API keys stored strictly server-side; never exposed to browser bundle',
        ],
      });
    })
  );

  app.post(
    '/api/settings/reindex/:workspaceId',
    asyncRoute(async (req, res) => {
      const chunks = db
        .prepare('SELECT id, content FROM document_chunks WHERE workspace_id = ?')
        .all(req.params.workspaceId) as Array<{ id: string; content: string }>;

      let reindexed = 0;
      const batchSize = 12;
      for (let i = 0; i < chunks.length; i += batchSize) {
        const batch = chunks.slice(i, i + batchSize);
        const emb = await aiProvider.embedTexts(batch.map((b) => b.content));
        for (let j = 0; j < batch.length; j++) {
          const vec = emb.vectors[j] ?? computeLocalEmbedding(batch[j].content);
          db.prepare('UPDATE document_chunks SET embedding_model = ?, embedding_json = ? WHERE id = ?').run(
            emb.model,
            JSON.stringify(vec),
            batch[j].id
          );
          reindexed++;
        }
      }
      realtimeBus.emit({
        workspaceId: req.params.workspaceId,
        type: 'workspace_updated',
        payload: {
          reason: 'reindexed',
          message: `Re-indexed ${reindexed} vector chunk(s).`,
        },
      });
      res.json({ reindexed, providerStatus: aiProvider.getStatus() });
    })
  );

  app.post(
    '/api/evaluation/run',
    asyncRoute(async (req, res) => {
      const { workspaceId } = req.body as { workspaceId?: string };
      const workspaces = listWorkspaces(db);
      const targetWs = workspaceId || workspaces[0]?.id;
      if (!targetWs) {
        res.status(400).json({ error: 'No workspace available for evaluation.' });
        return;
      }
      const report = await runEvaluationSuite(db, targetWs);
      res.json(report);
    })
  );

  // Centralized error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    const status = /not found/i.test(message) ? 404 : /required|empty|unsupported|exceeds/i.test(message) ? 400 : 500;
    res.status(status).json({ error: message });
  });

  // Frontend mounting: Vite dev middleware or static dist
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}

const port = Number(process.env.PORT) || 3000;
createAppServer()
  .then((app) => {
    app.listen(port, '0.0.0.0', () => {
      console.log(`IMPACTMAP server listening on http://0.0.0.0:${port}`);
    });
  })
  .catch((err) => {
    console.error('Failed to start IMPACTMAP server:', err);
    process.exit(1);
  });
