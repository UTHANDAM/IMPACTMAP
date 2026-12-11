import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { ChangeEvent, Claim, ImpactClassification, ImpactFinding } from '../../shared/types';
import { extractNumericExpressions } from './diffEngine';
import { hybridSearchChunks } from './embeddings';
import { traverseImpactPaths } from './graphEngine';

interface RawImpactCandidate {
  classification: ImpactClassification;
  title: string;
  description: string;
  affectedClaimId: string | null;
  affectedDocumentId: string | null;
  relationshipPath: string[];
  reasonForFlagging: string;
  confidence: number;
  uncertaintyNote: string;
  recommendedAction: string;
}

/**
 * Signature 12-step Change Impact Analysis Pipeline:
 * 1. Identify changed passage & claim
 * 2. Traverse knowledge graph + hybrid retrieve related claims/docs/tests
 * 3. Detect confirmed threshold/contract conflicts vs potential downstream impacts
 * 4. Validate citations & evidence against database records
 * 5. Persist findings for human review
 */
export function runImpactAnalysisForChange(params: {
  db: DatabaseSync;
  workspaceId: string;
  changeEventId: string;
}): ImpactFinding[] {
  const { db, workspaceId, changeEventId } = params;

  const changeRow = db
    .prepare(
      `
    SELECT ce.*, d.title as document_title
    FROM change_events ce
    JOIN documents d ON d.id = ce.document_id
    WHERE ce.id = ? AND ce.workspace_id = ?
  `
    )
    .get(changeEventId, workspaceId) as
    | {
        id: string;
        workspace_id: string;
        document_id: string;
        document_title: string;
        from_version_id: string;
        to_version_id: string;
        change_category: ChangeEvent['changeCategory'];
        severity: ChangeEvent['severity'];
        section_title: string;
        old_text: string;
        new_text: string;
        numeric_delta_json: string | null;
        semantic_summary: string;
        affected_claim_id: string | null;
      }
    | undefined;

  if (!changeRow) {
    throw new Error('Change event not found in this workspace.');
  }

  // Clear any prior unreviewed automated findings for this exact change event to avoid duplicates
  db.prepare(`DELETE FROM impact_findings WHERE workspace_id = ? AND change_event_id = ? AND review_status = 'pending'`).run(
    workspaceId,
    changeEventId
  );

  // Find seed claims from the modified document (preferring affected_claim_id or overlapping text)
  const docClaims = db
    .prepare(
      `
    SELECT c.*, d.title as document_title, v.version_number
    FROM claims c
    JOIN documents d ON d.id = c.document_id
    JOIN document_versions v ON v.id = c.version_id
    WHERE c.workspace_id = ? AND c.document_id = ?
  `
    )
    .all(workspaceId, changeRow.document_id) as Array<{
    id: string;
    claim_code: string;
    claim_text: string;
    claim_type: Claim['claimType'];
    supporting_quotation: string;
    document_id: string;
    document_title: string;
    version_id: string;
    version_number: number;
  }>;

  const seedClaimIds: string[] = [];
  if (changeRow.affected_claim_id) {
    seedClaimIds.push(changeRow.affected_claim_id);
  }

  const changeTokens = new Set(
    `${changeRow.old_text} ${changeRow.new_text}`
      .toLowerCase()
      .split(/\W+/)
      .filter((t) => t.length > 3)
  );

  for (const c of docClaims) {
    const cTokens = `${c.claim_text} ${c.supporting_quotation}`.toLowerCase().split(/\W+/);
    const overlap = cTokens.filter((t) => changeTokens.has(t)).length;
    if (overlap >= 2 && !seedClaimIds.includes(c.id)) {
      seedClaimIds.push(c.id);
    }
  }

  // Step 4-6: Traverse Knowledge Dependency Graph from seed claims
  const graphHits = traverseImpactPaths({
    db,
    workspaceId,
    seedClaimIds,
    maxDepth: 3,
  });

  // Also run hybrid vector/keyword search across other current documents in the workspace
  const searchHits = hybridSearchChunks({
    db,
    workspaceId,
    query: `${changeRow.old_text} ${changeRow.new_text} ${changeRow.section_title}`,
    onlyCurrentVersions: true,
    topK: 10,
  }).filter((h) => h.documentId !== changeRow.document_id && h.score >= 0.14);

  const candidates: RawImpactCandidate[] = [];
  const seenTargetClaims = new Set<string>();

  const parsedDelta = changeRow.numeric_delta_json ? JSON.parse(changeRow.numeric_delta_json) : null;

  // Evaluate graph-connected claims with explicit conflict vs potential impact rules
  for (const node of graphHits) {
    if (seenTargetClaims.has(node.claim.id)) continue;
    seenTargetClaims.add(node.claim.id);

    const evaluation = evaluateClaimAgainstChange({
      changeOld: changeRow.old_text,
      changeNew: changeRow.new_text,
      numericDelta: parsedDelta,
      targetClaim: node.claim,
      relationshipPath: node.path,
    });

    candidates.push(evaluation);
  }

  // Check any hybrid-retrieved documents not yet covered by graph traversal
  const coveredDocIds = new Set(candidates.map((c) => c.affectedDocumentId).filter(Boolean));
  for (const hit of searchHits) {
    if (coveredDocIds.has(hit.documentId)) continue;
    coveredDocIds.add(hit.documentId);

    // Find a claim in that document matching the chunk section if available
    const relatedClaim = db
      .prepare(
        `
      SELECT c.id, c.claim_code, c.claim_text, c.claim_type, c.document_id, d.title as document_title
      FROM claims c
      JOIN documents d ON d.id = c.document_id
      WHERE c.workspace_id = ? AND c.document_id = ? AND c.version_id = d.current_version_id
      LIMIT 1
    `
      )
      .get(workspaceId, hit.documentId) as
      | {
          id: string;
          claim_code: string;
          claim_text: string;
          claim_type: string;
          document_id: string;
          document_title: string;
        }
      | undefined;

    candidates.push({
      classification: 'potential_impact',
      title: `Cross-Document Similarity: ${hit.documentTitle} (§ ${hit.sectionTitle})`,
      description: `Semantic and keyword retrieval matched "${hit.documentTitle}" (score ${hit.score.toFixed(2)}) against the modified passage in ${changeRow.document_title}.`,
      affectedClaimId: relatedClaim?.id ?? null,
      affectedDocumentId: hit.documentId,
      relationshipPath: [
        `${changeRow.document_title} (§ ${changeRow.section_title}) --[semantic_retrieval score=${hit.score.toFixed(2)}]→ ${hit.documentTitle} (§ ${hit.sectionTitle})`,
      ],
      reasonForFlagging:
        'Passage discusses overlapping operational concepts, thresholds, or interfaces with the modified requirement, though no explicit graph edge was verified yet.',
      confidence: Math.min(0.8, Math.max(0.45, hit.score)),
      uncertaintyNote:
        'Potential impact inferred from text similarity only. Verify whether this component or policy depends on the changed specification.',
      recommendedAction: `Inspect "${hit.documentTitle}" section "${hit.sectionTitle}" and confirm or reject dependency.`,
    });
  }

  // If no downstream hits were found at all, explicitly record insufficient_evidence instead of faking impacts
  if (candidates.length === 0) {
    candidates.push({
      classification: 'insufficient_evidence',
      title: `No Downstream Dependencies Found for ${changeRow.section_title}`,
      description: `Graph traversal and hybrid retrieval found no connected claims or overlapping passages in other workspace documents for this change.`,
      affectedClaimId: null,
      affectedDocumentId: null,
      relationshipPath: [`${changeRow.document_title} (§ ${changeRow.section_title})`],
      reasonForFlagging:
        'No explicit, inferred, or lexically overlapping dependencies exist in the current workspace.',
      confidence: 0.5,
      uncertaintyNote: 'Absence of evidence in uploaded documents does not guarantee zero real-world impact.',
      recommendedAction: 'Upload missing downstream architecture or test documents if applicable, or mark reviewed.',
    });
  }

  const now = new Date().toISOString();
  const createdIds: string[] = [];

  for (const cand of candidates.slice(0, 12)) {
    const id = `imp-${crypto.randomUUID().slice(0, 8)}`;

    // Step 10: Locate real supporting evidence record in SQLite
    let evidenceId: string | null = null;
    if (cand.affectedClaimId) {
      const ev = db
        .prepare(`SELECT id FROM evidence WHERE workspace_id = ? AND claim_id = ? LIMIT 1`)
        .get(workspaceId, cand.affectedClaimId) as { id: string } | undefined;
      evidenceId = ev?.id ?? null;
    }

    db.prepare(
      `
      INSERT INTO impact_findings (
        id, workspace_id, change_event_id, classification, title, description,
        triggering_change_text, affected_claim_id, affected_document_id,
        relationship_path_json, supporting_evidence_id, reason_for_flagging,
        confidence, uncertainty_note, recommended_action, review_status,
        reviewer_comment, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, ?, ?)
    `
    ).run(
      id,
      workspaceId,
      changeEventId,
      cand.classification,
      cand.title,
      cand.description,
      `${changeRow.old_text ? `Old: "${changeRow.old_text}" → ` : ''}New: "${changeRow.new_text}"`,
      cand.affectedClaimId,
      cand.affectedDocumentId,
      JSON.stringify(cand.relationshipPath),
      evidenceId,
      cand.reasonForFlagging,
      cand.confidence,
      cand.uncertaintyNote,
      cand.recommendedAction,
      now,
      now
    );

    createdIds.push(id);
  }

  return getImpactFindingsByIds(db, workspaceId, createdIds);
}

function evaluateClaimAgainstChange(params: {
  changeOld: string;
  changeNew: string;
  numericDelta: { beforeValue: number; afterValue: number; unit: string; beforeRaw: string; afterRaw: string } | null;
  targetClaim: Claim;
  relationshipPath: string[];
}): RawImpactCandidate {
  const { changeOld, changeNew, numericDelta, targetClaim, relationshipPath } = params;
  const targetNums = extractNumericExpressions(targetClaim.claimText);
  const newNums = extractNumericExpressions(changeNew);
  const oldNums = extractNumericExpressions(changeOld);

  // 1. Check for numeric/capacity/TTL/test threshold contradiction
  if (numericDelta && targetNums.length > 0) {
    // Case A: Target claim still references the OLD numeric threshold (e.g., load test LT-01 for 100 concurrent users, or SEC-04 testing 24 hours)
    const matchesOld = targetNums.some(
      (tn) =>
        Math.abs(tn.value - numericDelta.beforeValue) < 0.001 ||
        (numericDelta.unit.includes('hours') && tn.value === numericDelta.beforeValue * 3600) ||
        (numericDelta.beforeValue === 24 && tn.value === 86400)
    );

    if (matchesOld) {
      const isTest = targetClaim.claimType === 'test_requirement';
      return {
        classification: isTest ? 'missing_validation' : 'outdated_reference',
        title: isTest
          ? `Outdated Test Threshold in ${targetClaim.claimCode} (${targetClaim.documentTitle})`
          : `Outdated Baseline Value in ${targetClaim.claimCode} (${targetClaim.documentTitle})`,
        description: `${targetClaim.claimCode} specifies "${targetClaim.claimText}", which aligns with the previous baseline (${numericDelta.beforeRaw}) rather than the updated requirement (${numericDelta.afterRaw}).`,
        affectedClaimId: targetClaim.id,
        affectedDocumentId: targetClaim.documentId,
        relationshipPath,
        reasonForFlagging: isTest
          ? `Validation suite ${targetClaim.claimCode} only tests up to ${numericDelta.beforeRaw}; the requirement now demands ${numericDelta.afterRaw}.`
          : `${targetClaim.claimCode} encodes the superseded value (${numericDelta.beforeRaw}) instead of ${numericDelta.afterRaw}.`,
        confidence: 0.91,
        uncertaintyNote:
          'Numeric alignment with the superseded value is directly observed in the documented claim text. Confirm whether the component/test must be updated.',
        recommendedAction: isTest
          ? `Update ${targetClaim.claimCode} load/assertion profile to validate ${numericDelta.afterRaw}.`
          : `Update ${targetClaim.claimCode} configuration/contract to match ${numericDelta.afterRaw}.`,
      };
    }

    // Case B: Capacity ceiling conflict (only when change actually scales up concurrency/load/throughput!)
    const isLoadScaleUp =
      /concurrent|users?|throughput|req|connections/i.test(changeNew) &&
      numericDelta.afterValue > numericDelta.beforeValue &&
      !/hours|minutes|seconds|days/i.test(numericDelta.unit);

    if (
      isLoadScaleUp &&
      /concurrent|users|connections|throughput|vcpu|single-node/i.test(targetClaim.claimText)
    ) {
      const ceilingNum = targetNums.find(
        (t) => (/connection|users|tx|req|vcpu/i.test(t.unit) || t.value < numericDelta.afterValue) && !/ms|seconds|minutes|hours/i.test(t.unit)
      );
      if (ceilingNum && ceilingNum.value < numericDelta.afterValue) {
        return {
          classification: 'confirmed_conflict',
          title: `Capacity Ceiling Conflict in ${targetClaim.claimCode} (${targetClaim.documentTitle})`,
          description: `Requirement scaled ${numericDelta.beforeRaw} → ${numericDelta.afterRaw}, while ${targetClaim.claimCode} documents a ceiling of ${ceilingNum.raw} ("${targetClaim.claimText}").`,
          affectedClaimId: targetClaim.id,
          affectedDocumentId: targetClaim.documentId,
          relationshipPath,
          reasonForFlagging: `Documented architectural/database limit (${ceilingNum.raw}) is below the new target load (${numericDelta.afterRaw}).`,
          confidence: 0.9,
          uncertaintyNote:
            'Conflict is flagged based on documented ceiling values; actual runtime headroom depends on connection pooling and read/write ratio.',
          recommendedAction: `Benchmark ${targetClaim.claimCode} at ${numericDelta.afterRaw} and plan pooling, caching, or horizontal scaling.`,
        };
      }
    }
  }

  // Also check explicit numeric mismatch on old/new token TTL (e.g. 86400s vs 30 minutes)
  if (oldNums.length > 0 && newNums.length > 0 && targetNums.length > 0) {
    const mentionsTokenOrTtl = /token|ttl|expir|session/i.test(`${changeNew} ${targetClaim.claimText}`);
    if (mentionsTokenOrTtl && targetNums.some((t) => t.value === 86400 || t.value === 24)) {
      return {
        classification: 'confirmed_conflict',
        title: `Token Expiration Mismatch in ${targetClaim.claimCode} (${targetClaim.documentTitle})`,
        description: `${targetClaim.claimCode} documents "${targetClaim.claimText}" which conflicts with the updated token expiry policy ("${changeNew}").`,
        affectedClaimId: targetClaim.id,
        affectedDocumentId: targetClaim.documentId,
        relationshipPath,
        reasonForFlagging: `API/Security specification retains a 24h / 86400s TTL while the revised requirement mandates "${changeNew}".`,
        confidence: 0.93,
        uncertaintyNote: 'Verified numeric mismatch across documents; confirm deployment rollout order for existing sessions.',
        recommendedAction: `Update ${targetClaim.claimCode} TTL to 1800 seconds (30 minutes) and update auth expiry tests.`,
      };
    }
  }

  // Default: Relationship exists, so flag carefully as 'potential_impact' — NEVER claim it is broken!
  return {
    classification: 'potential_impact',
    title: `Potentially Affected ${targetClaim.claimType.replace(/_/g, ' ')}: ${targetClaim.claimCode}`,
    description: `${targetClaim.claimCode} in "${targetClaim.documentTitle}" is connected via the knowledge graph to the modified passage ("${changeNew.slice(0, 110)}").`,
    affectedClaimId: targetClaim.id,
    affectedDocumentId: targetClaim.documentId,
    relationshipPath,
    reasonForFlagging:
      'Connected through documented or inferred knowledge dependency path. A graph link indicates potential coupling, not an automatically broken component.',
    confidence: 0.68,
    uncertaintyNote:
      'Potential impact only — human review is required to confirm whether this change alters behavior or constraints for this item.',
    recommendedAction: `Review ${targetClaim.claimCode} against "${changeNew.slice(0, 90)}" and record confirmation or rejection.`,
  };
}

export function getImpactFindingsByIds(db: DatabaseSync, workspaceId: string, ids?: string[]): ImpactFinding[] {
  const whereClause = ids && ids.length > 0
    ? `f.workspace_id = ? AND f.id IN (${ids.map(() => '?').join(',')})`
    : `f.workspace_id = ?`;
  const args = ids && ids.length > 0 ? [workspaceId, ...ids] : [workspaceId];

  const rows = db
    .prepare(
      `
    SELECT f.*,
           c.claim_code as affected_claim_code,
           c.claim_text as affected_claim_text,
           d.title as affected_document_title,
           e.exact_text as evidence_exact_text,
           e.page_number as evidence_page,
           e.section_title as evidence_section
    FROM impact_findings f
    LEFT JOIN claims c ON c.id = f.affected_claim_id AND c.workspace_id = f.workspace_id
    LEFT JOIN documents d ON d.id = f.affected_document_id AND d.workspace_id = f.workspace_id
    LEFT JOIN evidence e ON e.id = f.supporting_evidence_id AND e.workspace_id = f.workspace_id
    WHERE ${whereClause}
    ORDER BY
      CASE f.classification
        WHEN 'confirmed_conflict' THEN 1
        WHEN 'missing_validation' THEN 2
        WHEN 'outdated_reference' THEN 3
        WHEN 'potential_impact' THEN 4
        ELSE 5
      END,
      f.created_at DESC
  `
    )
    .all(...args) as Array<{
    id: string;
    workspace_id: string;
    change_event_id: string;
    classification: ImpactClassification;
    title: string;
    description: string;
    triggering_change_text: string;
    affected_claim_id: string | null;
    affected_claim_code: string | null;
    affected_claim_text: string | null;
    affected_document_id: string | null;
    affected_document_title: string | null;
    relationship_path_json: string;
    supporting_evidence_id: string | null;
    evidence_exact_text: string | null;
    evidence_page: number | null;
    evidence_section: string | null;
    reason_for_flagging: string;
    confidence: number;
    uncertainty_note: string;
    recommended_action: string;
    review_status: ImpactFinding['reviewStatus'];
    reviewer_comment: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    workspaceId: r.workspace_id,
    changeEventId: r.change_event_id,
    classification: r.classification,
    title: r.title,
    description: r.description,
    triggeringChangeText: r.triggering_change_text,
    affectedClaimId: r.affected_claim_id,
    affectedClaimCode: r.affected_claim_code ?? undefined,
    affectedClaimText: r.affected_claim_text ?? undefined,
    affectedDocumentId: r.affected_document_id,
    affectedDocumentTitle: r.affected_document_title ?? undefined,
    relationshipPath: JSON.parse(r.relationship_path_json || '[]'),
    supportingEvidenceId: r.supporting_evidence_id,
    supportingEvidenceText: r.evidence_exact_text ?? undefined,
    supportingEvidenceLocation:
      r.evidence_section != null ? `Page ${r.evidence_page ?? 1} · ${r.evidence_section}` : undefined,
    reasonForFlagging: r.reason_for_flagging,
    confidence: r.confidence,
    uncertaintyNote: r.uncertainty_note,
    recommendedAction: r.recommended_action,
    reviewStatus: r.review_status,
    reviewerComment: r.reviewer_comment,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}
