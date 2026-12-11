import type { DatabaseSync } from 'node:sqlite';

const LOCAL_DIM = 256;

function fnv1aHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Lightweight, zero-GPU local embedding projection (256-dim L2-normalized).
 * Combines word unigrams, word bigrams, and character trigrams via signed feature hashing.
 */
export function computeLocalEmbedding(text: string): number[] {
  const vec = new Float32Array(LOCAL_DIM);
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s./_-]/g, ' ').trim();
  const tokens = normalized.split(/\s+/).filter((t) => t.length >= 2);

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const h1 = fnv1aHash(`w:${tok}`);
    const sign1 = (h1 & 1) === 0 ? 1 : -1;
    vec[h1 % LOCAL_DIM] += sign1 * 2.0;

    if (i + 1 < tokens.length) {
      const bigram = `${tok}_${tokens[i + 1]}`;
      const hb = fnv1aHash(`b:${bigram}`);
      vec[hb % LOCAL_DIM] += ((hb & 1) === 0 ? 1 : -1) * 1.5;
    }

    if (tok.length >= 3) {
      for (let c = 0; c <= tok.length - 3; c++) {
        const tri = tok.slice(c, c + 3);
        const ht = fnv1aHash(`t:${tri}`);
        vec[ht % LOCAL_DIM] += ((ht & 1) === 0 ? 1 : -1) * 0.45;
      }
    }
  }

  let normSq = 0;
  for (let i = 0; i < LOCAL_DIM; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < LOCAL_DIM; i++) {
      vec[i] /= norm;
    }
  }

  return Array.from(vec, (v) => Number(v.toFixed(5)));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

const STOPWORDS = new Set([
  'the', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am',
  'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'where', 'why', 'how',
  'what', 'which', 'who', 'whom', 'whose', 'this', 'that', 'these', 'those',
  'it', 'its', 'they', 'them', 'their', 'we', 'our', 'you', 'your', 'he', 'she',
  'do', 'does', 'did', 'done', 'can', 'could', 'will', 'would', 'shall', 'should',
  'may', 'might', 'must', 'have', 'has', 'had', 'having',
  'in', 'on', 'at', 'by', 'for', 'from', 'to', 'of', 'with', 'about', 'into', 'onto',
  'as', 'per', 'vs', 'via', 'between', 'under', 'over', 'after', 'before',
  'tell', 'give', 'show', 'find', 'list', 'explain', 'describe', 'summarize', 'summary',
  'overview', 'mention', 'mentions', 'say', 'says', 'said', 'according', 'based',
  'document', 'documents', 'doc', 'file', 'files', 'uploaded', 'current', 'workspace',
  'any', 'all', 'some', 'many', 'much', 'more', 'most', 'very', 'also', 'only',
]);

export function tokenizeMeaningful(text: string): string[] {
  const rawTokens = text
    .toLowerCase()
    .split(/\W+/)
    .filter((t) => t.length >= 2);
  const meaningful = rawTokens.filter((t) => !STOPWORDS.has(t));
  return meaningful.length > 0 ? meaningful : rawTokens;
}

export function keywordScore(query: string, content: string): number {
  const qTokens = tokenizeMeaningful(query);
  if (qTokens.length === 0) return 0;

  const lowerContent = content.toLowerCase();
  const contentWords = lowerContent.split(/\W+/).filter((w) => w.length >= 2);

  let hits = 0;
  for (const tok of qTokens) {
    if (lowerContent.includes(tok)) {
      hits += 1;
    } else if (tok.length >= 5) {
      const prefix = tok.slice(0, Math.min(tok.length - 1, 5));
      if (contentWords.some((cw) => cw.startsWith(prefix))) {
        hits += 0.75;
      }
    }
  }
  return Math.min(1, hits / qTokens.length);
}

export interface SearchChunkHit {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  versionId: string;
  versionNumber: number;
  pageNumber: number;
  sectionTitle: string;
  content: string;
  score: number;
  vectorScore: number;
  lexicalScore: number;
}

export function hybridSearchChunks(params: {
  db: DatabaseSync;
  workspaceId: string;
  query: string;
  queryEmbedding?: number[] | null;
  documentId?: string;
  versionId?: string;
  onlyCurrentVersions?: boolean;
  topK?: number;
}): SearchChunkHit[] {
  const { db, workspaceId, query, queryEmbedding, documentId, versionId, onlyCurrentVersions = true, topK = 8 } = params;

  const conditions: string[] = ['c.workspace_id = ?'];
  const args: (string | number)[] = [workspaceId];

  if (documentId) {
    conditions.push('c.document_id = ?');
    args.push(documentId);
  }
  if (versionId) {
    conditions.push('c.version_id = ?');
    args.push(versionId);
  } else if (onlyCurrentVersions) {
    conditions.push('c.version_id = d.current_version_id');
  }

  const sql = `
    SELECT c.id as chunk_id, c.document_id, d.title as document_title,
           c.version_id, v.version_number, c.page_number, c.section_title,
           c.content, c.embedding_json, c.embedding_model
    FROM document_chunks c
    JOIN documents d ON d.id = c.document_id AND d.workspace_id = c.workspace_id
    JOIN document_versions v ON v.id = c.version_id AND v.workspace_id = c.workspace_id
    WHERE ${conditions.join(' AND ')}
  `;

  const rows = db.prepare(sql).all(...args) as Array<{
    chunk_id: string;
    document_id: string;
    document_title: string;
    version_id: string;
    version_number: number;
    page_number: number;
    section_title: string;
    content: string;
    embedding_json: string;
    embedding_model: string;
  }>;

  const localQueryVec = computeLocalEmbedding(query);

  const scored = rows.map((row) => {
    let chunkVec: number[] = [];
    try {
      chunkVec = JSON.parse(row.embedding_json);
    } catch {
      chunkVec = [];
    }

    const useExternal = Boolean(queryEmbedding && queryEmbedding.length === chunkVec.length && chunkVec.length > LOCAL_DIM);
    const vecToUse = useExternal && queryEmbedding ? queryEmbedding : localQueryVec;
    const targetVec = chunkVec.length === vecToUse.length ? chunkVec : computeLocalEmbedding(row.content);

    const rawVScore = Math.max(0, cosineSimilarity(vecToUse, targetVec));
    // Calibrate gemini-embedding-2 cosine similarities (~0.45 baseline -> 0..1 contrast range)
    const vScore = useExternal ? Math.max(0, Math.min(1, (rawVScore - 0.45) / 0.35)) : rawVScore;

    const bodyLexical = keywordScore(query, `${row.section_title} ${row.content}`);
    const titleLexical = keywordScore(query, row.document_title);
    const lScore = bodyLexical > 0 ? Math.min(1, bodyLexical + titleLexical * 0.18) : titleLexical * 0.3;

    const combined =
      lScore === 0 && vScore < 0.32 ? vScore * 0.25 : vScore * 0.52 + lScore * 0.48;

    return {
      chunkId: row.chunk_id,
      documentId: row.document_id,
      documentTitle: row.document_title,
      versionId: row.version_id,
      versionNumber: row.version_number,
      pageNumber: row.page_number,
      sectionTitle: row.section_title,
      content: row.content,
      score: Number(combined.toFixed(4)),
      vectorScore: Number(vScore.toFixed(4)),
      lexicalScore: Number(lScore.toFixed(4)),
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK);
}

