import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

let dbInstance: DatabaseSync | null = null;

export function getDbPath(): string {
  const configured = process.env.SQLITE_DB_PATH?.trim();
  if (configured) {
    return path.resolve(process.cwd(), configured);
  }
  return path.resolve(process.cwd(), 'data', 'impactmap.db');
}

export function getDb(customPath?: string): DatabaseSync {
  if (dbInstance && !customPath) {
    return dbInstance;
  }

  const dbPath = customPath ?? getDbPath();
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');

  initSchema(db);

  if (!customPath) {
    dbInstance = db;
  }
  return db;
}

export function resetDbForTests(db: DatabaseSync): void {
  dbInstance = db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'architect',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      title TEXT NOT NULL,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_extension TEXT NOT NULL,
      doc_category TEXT NOT NULL DEFAULT 'specification',
      current_version_id TEXT,
      current_version_number INTEGER NOT NULL DEFAULT 1,
      is_sample INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS document_versions (
      id TEXT PRIMARY KEY,
      document_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      version_label TEXT NOT NULL,
      file_hash TEXT NOT NULL,
      text_hash TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      page_count INTEGER NOT NULL DEFAULT 1,
      processing_status TEXT NOT NULL DEFAULT 'processed',
      processing_notes TEXT,
      raw_text TEXT NOT NULL,
      extracted_summary TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS document_chunks (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      page_number INTEGER NOT NULL DEFAULT 1,
      section_title TEXT NOT NULL DEFAULT 'General',
      content TEXT NOT NULL,
      start_offset INTEGER NOT NULL DEFAULT 0,
      end_offset INTEGER NOT NULL DEFAULT 0,
      token_estimate INTEGER NOT NULL DEFAULT 0,
      embedding_model TEXT NOT NULL DEFAULT 'local-trigram-256',
      embedding_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS claims (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      claim_code TEXT NOT NULL,
      claim_text TEXT NOT NULL,
      claim_type TEXT NOT NULL,
      page_number INTEGER NOT NULL DEFAULT 1,
      section_title TEXT NOT NULL DEFAULT 'General',
      supporting_quotation TEXT NOT NULL,
      extraction_method TEXT NOT NULL DEFAULT 'deterministic_rule',
      confidence REAL NOT NULL DEFAULT 0.75,
      verification_status TEXT NOT NULL DEFAULT 'pending',
      reviewer_notes TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS evidence (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      claim_id TEXT,
      document_id TEXT NOT NULL,
      version_id TEXT NOT NULL,
      chunk_id TEXT,
      page_number INTEGER NOT NULL DEFAULT 1,
      section_title TEXT NOT NULL DEFAULT 'General',
      exact_text TEXT NOT NULL,
      evidence_status TEXT NOT NULL DEFAULT 'ai_extracted',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (claim_id) REFERENCES claims(id) ON DELETE CASCADE,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (version_id) REFERENCES document_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (chunk_id) REFERENCES document_chunks(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS relationships (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      source_claim_id TEXT NOT NULL,
      target_claim_id TEXT NOT NULL,
      relationship_type TEXT NOT NULL,
      origin TEXT NOT NULL DEFAULT 'ai_inferred',
      confidence REAL NOT NULL DEFAULT 0.7,
      provenance_note TEXT NOT NULL,
      evidence_id TEXT,
      verification_status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (source_claim_id) REFERENCES claims(id) ON DELETE CASCADE,
      FOREIGN KEY (target_claim_id) REFERENCES claims(id) ON DELETE CASCADE,
      FOREIGN KEY (evidence_id) REFERENCES evidence(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS change_events (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      from_version_id TEXT NOT NULL,
      to_version_id TEXT NOT NULL,
      change_category TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'medium',
      section_title TEXT NOT NULL DEFAULT 'General',
      old_text TEXT NOT NULL,
      new_text TEXT NOT NULL,
      numeric_delta_json TEXT,
      semantic_summary TEXT NOT NULL,
      affected_claim_id TEXT,
      verification_status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE,
      FOREIGN KEY (from_version_id) REFERENCES document_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (to_version_id) REFERENCES document_versions(id) ON DELETE CASCADE,
      FOREIGN KEY (affected_claim_id) REFERENCES claims(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS impact_findings (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      change_event_id TEXT NOT NULL,
      classification TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      triggering_change_text TEXT NOT NULL,
      affected_claim_id TEXT,
      affected_document_id TEXT,
      relationship_path_json TEXT NOT NULL,
      supporting_evidence_id TEXT,
      reason_for_flagging TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 0.65,
      uncertainty_note TEXT NOT NULL,
      recommended_action TEXT NOT NULL,
      review_status TEXT NOT NULL DEFAULT 'pending',
      reviewer_comment TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,
      FOREIGN KEY (change_event_id) REFERENCES change_events(id) ON DELETE CASCADE,
      FOREIGN KEY (affected_claim_id) REFERENCES claims(id) ON DELETE SET NULL,
      FOREIGN KEY (affected_document_id) REFERENCES documents(id) ON DELETE SET NULL,
      FOREIGN KEY (supporting_evidence_id) REFERENCES evidence(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      action TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      reviewer_name TEXT NOT NULL DEFAULT 'Lead Architect',
      created_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      workspace_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      citations_json TEXT NOT NULL DEFAULT '[]',
      referenced_claim_ids_json TEXT NOT NULL DEFAULT '[]',
      abstained INTEGER NOT NULL DEFAULT 0,
      uncertainty_note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_docs_workspace ON documents(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_versions_doc ON document_versions(document_id, workspace_id);
    CREATE INDEX IF NOT EXISTS idx_chunks_workspace_ver ON document_chunks(workspace_id, version_id);
    CREATE INDEX IF NOT EXISTS idx_claims_workspace_ver ON claims(workspace_id, version_id);
    CREATE INDEX IF NOT EXISTS idx_evidence_workspace ON evidence(workspace_id, claim_id);
    CREATE INDEX IF NOT EXISTS idx_rel_workspace ON relationships(workspace_id, source_claim_id, target_claim_id);
    CREATE INDEX IF NOT EXISTS idx_changes_workspace ON change_events(workspace_id, document_id);
    CREATE INDEX IF NOT EXISTS idx_impacts_workspace ON impact_findings(workspace_id, change_event_id);
    CREATE INDEX IF NOT EXISTS idx_reviews_workspace ON reviews(workspace_id, target_type, target_id);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, workspace_id);
  `);

  // Ensure default local user record exists for audit attribution
  const existingUser = db.prepare('SELECT id FROM users WHERE id = ?').get('usr-default') as { id: string } | undefined;
  if (!existingUser) {
    db.prepare('INSERT INTO users (id, name, email, role, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('usr-default', 'Lead Systems Architect', 'architect@impactmap.local', 'architect', new Date().toISOString());
  }
}
