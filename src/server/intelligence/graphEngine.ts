import type { DatabaseSync } from 'node:sqlite';
import type { Claim, Relationship, RelationshipOrigin, RelationshipType } from '../../shared/types';

export interface GraphTraversalNode {
  claim: Claim;
  depth: number;
  path: string[];
  relationships: Relationship[];
}

export function getWorkspaceRelationships(db: DatabaseSync, workspaceId: string): Relationship[] {
  const rows = db
    .prepare(
      `
    SELECT r.*,
           sc.claim_code as source_claim_code, sc.claim_text as source_claim_text, sd.title as source_doc_title,
           tc.claim_code as target_claim_code, tc.claim_text as target_claim_text, td.title as target_doc_title
    FROM relationships r
    JOIN claims sc ON sc.id = r.source_claim_id AND sc.workspace_id = r.workspace_id
    JOIN claims tc ON tc.id = r.target_claim_id AND tc.workspace_id = r.workspace_id
    JOIN documents sd ON sd.id = sc.document_id
    JOIN documents td ON td.id = tc.document_id
    WHERE r.workspace_id = ?
    ORDER BY r.created_at DESC
  `
    )
    .all(workspaceId) as Array<{
    id: string;
    workspace_id: string;
    source_claim_id: string;
    target_claim_id: string;
    source_claim_code: string;
    source_claim_text: string;
    source_doc_title: string;
    target_claim_code: string;
    target_claim_text: string;
    target_doc_title: string;
    relationship_type: RelationshipType;
    origin: RelationshipOrigin;
    confidence: number;
    provenance_note: string;
    evidence_id: string | null;
    verification_status: Relationship['verificationStatus'];
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    workspaceId: r.workspace_id,
    sourceClaimId: r.source_claim_id,
    targetClaimId: r.target_claim_id,
    sourceClaimCode: r.source_claim_code,
    sourceClaimText: r.source_claim_text,
    sourceDocumentTitle: r.source_doc_title,
    targetClaimCode: r.target_claim_code,
    targetClaimText: r.target_claim_text,
    targetDocumentTitle: r.target_doc_title,
    relationshipType: r.relationship_type,
    origin: r.origin,
    confidence: r.confidence,
    provenanceNote: r.provenance_note,
    evidenceId: r.evidence_id,
    verificationStatus: r.verification_status,
    createdAt: r.created_at,
  }));
}

/**
 * Deterministic BFS traversal over the knowledge dependency graph up to maxDepth hops.
 * Tracks exact hop-by-hop provenance paths for impact analysis.
 */
export function traverseImpactPaths(params: {
  db: DatabaseSync;
  workspaceId: string;
  seedClaimIds: string[];
  maxDepth?: number;
}): GraphTraversalNode[] {
  const { db, workspaceId, seedClaimIds, maxDepth = 3 } = params;
  const allRelationships = getWorkspaceRelationships(db, workspaceId);

  const claimRows = db
    .prepare(
      `
    SELECT c.*, d.title as document_title, v.version_number
    FROM claims c
    JOIN documents d ON d.id = c.document_id
    JOIN document_versions v ON v.id = c.version_id
    WHERE c.workspace_id = ?
  `
    )
    .all(workspaceId) as Array<{
    id: string;
    workspace_id: string;
    document_id: string;
    version_id: string;
    document_title: string;
    version_number: number;
    claim_code: string;
    claim_text: string;
    claim_type: Claim['claimType'];
    page_number: number;
    section_title: string;
    supporting_quotation: string;
    extraction_method: Claim['extractionMethod'];
    confidence: number;
    verification_status: Claim['verificationStatus'];
    reviewer_notes: string | null;
    created_at: string;
    updated_at: string;
  }>;

  const claimMap = new Map<string, Claim>();
  for (const row of claimRows) {
    claimMap.set(row.id, {
      id: row.id,
      workspaceId: row.workspace_id,
      documentId: row.document_id,
      versionId: row.version_id,
      documentTitle: row.document_title,
      versionNumber: row.version_number,
      claimCode: row.claim_code,
      claimText: row.claim_text,
      claimType: row.claim_type,
      pageNumber: row.page_number,
      sectionTitle: row.section_title,
      supportingQuotation: row.supporting_quotation,
      extractionMethod: row.extraction_method,
      confidence: row.confidence,
      verificationStatus: row.verification_status,
      reviewerNotes: row.reviewer_notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  }

  // Build undirected adjacency list preserving direction label
  const adj = new Map<string, Array<{ neighborId: string; rel: Relationship; label: string }>>();
  for (const rel of allRelationships) {
    const sList = adj.get(rel.sourceClaimId) ?? [];
    sList.push({
      neighborId: rel.targetClaimId,
      rel,
      label: `--[${rel.relationshipType} (${rel.origin})]→`,
    });
    adj.set(rel.sourceClaimId, sList);

    const tList = adj.get(rel.targetClaimId) ?? [];
    tList.push({
      neighborId: rel.sourceClaimId,
      rel,
      label: `←[${rel.relationshipType} (${rel.origin})]--`,
    });
    adj.set(rel.targetClaimId, tList);
  }

  const visited = new Set<string>(seedClaimIds);
  const results: GraphTraversalNode[] = [];
  const queue: Array<{ claimId: string; depth: number; path: string[]; rels: Relationship[] }> = [];

  for (const seedId of seedClaimIds) {
    const seed = claimMap.get(seedId);
    if (seed) {
      queue.push({
        claimId: seedId,
        depth: 0,
        path: [`${seed.claimCode} (${seed.documentTitle})`],
        rels: [],
      });
    }
  }

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.depth >= maxDepth) continue;

    const neighbors = adj.get(current.claimId) ?? [];
    for (const edge of neighbors) {
      if (visited.has(edge.neighborId)) continue;
      const neighborClaim = claimMap.get(edge.neighborId);
      if (!neighborClaim) continue;

      visited.add(edge.neighborId);
      const nextPath = [
        ...current.path,
        `${edge.label} ${neighborClaim.claimCode} (${neighborClaim.documentTitle})`,
      ];
      const nextRels = [...current.rels, edge.rel];
      const node: GraphTraversalNode = {
        claim: neighborClaim,
        depth: current.depth + 1,
        path: nextPath,
        relationships: nextRels,
      };
      results.push(node);
      queue.push({
        claimId: edge.neighborId,
        depth: current.depth + 1,
        path: nextPath,
        rels: nextRels,
      });
    }
  }

  return results;
}

/**
 * Infers candidate cross-document relationships for newly extracted claims using keyword overlap
 * and explicit domain heuristics, clearly tagged as 'ai_inferred' (never presented as verified).
 */
export function inferCandidateRelationships(params: {
  newClaims: Claim[];
  existingClaims: Claim[];
}): Array<{
  sourceClaimId: string;
  targetClaimId: string;
  relationshipType: RelationshipType;
  origin: RelationshipOrigin;
  confidence: number;
  provenanceNote: string;
}> {
  const inferred: Array<{
    sourceClaimId: string;
    targetClaimId: string;
    relationshipType: RelationshipType;
    origin: RelationshipOrigin;
    confidence: number;
    provenanceNote: string;
  }> = [];

  const topicClusters: Array<{ keywords: RegExp; relType: RelationshipType }> = [
    { keywords: /\b(concurrent|users?|load|throughput|connection|pool|vcpu|autoscal)\b/i, relType: 'depends_on' },
    { keywords: /\b(token|jwt|session|expire|ttl|auth|login)\b/i, relType: 'affects' },
    { keywords: /\b(test|lt-\d+|sec-\d+|suite|assert|p95)\b/i, relType: 'validates' },
    { keywords: /\b(\/api\/|endpoint|upload|sync|payload)\b/i, relType: 'references' },
    { keywords: /\b(sqlite|wal|schema|table|database|write lock)\b/i, relType: 'implements' },
  ];

  const seenPairs = new Set<string>();

  for (const nc of params.newClaims) {
    for (const ec of params.existingClaims) {
      if (nc.id === ec.id || nc.documentId === ec.documentId) continue;
      const pairKey = [nc.id, ec.id].sort().join(':');
      if (seenPairs.has(pairKey)) continue;

      for (const cluster of topicClusters) {
        if (cluster.keywords.test(nc.claimText) && cluster.keywords.test(ec.claimText)) {
          seenPairs.add(pairKey);
          const relType: RelationshipType =
            nc.claimType === 'test_requirement' || ec.claimType === 'test_requirement'
              ? 'validates'
              : cluster.relType;
          inferred.push({
            sourceClaimId: nc.id,
            targetClaimId: ec.id,
            relationshipType: relType,
            origin: 'ai_inferred',
            confidence: 0.72,
            provenanceNote: `Inferred shared technical domain between ${nc.claimCode} and ${ec.claimCode}. Requires human verification.`,
          });
          break;
        }
      }
      if (inferred.length >= 16) return inferred;
    }
  }

  return inferred;
}
