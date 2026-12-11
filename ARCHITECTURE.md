# IMPACTMAP Architecture & Security Documentation

## 1. Environment Capabilities & Architectural Choices

- **Runtime**: Node.js `v22` + Express (`server.ts`) + React 19 + TypeScript + Tailwind CSS v4 + Vite 8.
- **Database**: Built-in `node:sqlite` (`DatabaseSync`) with `PRAGMA journal_mode = WAL`, `PRAGMA foreign_keys = ON`, and composite `workspace_id` indexes. Zero external database provisioning or native C++ build dependencies required.
- **Vector Search & Resource Footprint (<= 8 GB RAM, no GPU)**:
  - Stores embeddings persistently in SQLite (`document_chunks.embedding_json`).
  - Uses `gemini-embedding-2` (batched lazily) when `GEMINI_API_KEY` is configured, or a zero-dependency **256-dimensional signed feature-hashing trigram/token dense projection** (`local-trigram-256`) requiring < 2 MB RAM.
  - Hybrid search combines normalized cosine similarity (`0.55`) with lexical token overlap (`0.45`).
- **AI Provider Abstraction (`src/server/ai/provider.ts`)**:
  - Supports `GeminiProvider` (`@google/genai`, `gemini-4-hydrogen` with structured JSON `responseSchema`), `OllamaProvider`, and `DeterministicProvider`.
  - Deterministic code handles SHA-256 hashing, Myers/LCS diffing, numeric unit conversions, BFS graph traversal, citation/quotation verification, SQLite transactions, and workspace access checks.

## 2. Database Schema (13 Core Entities)

1. `users` — Reviewer attribution records.
2. `workspaces` — Isolated knowledge containers (`is_sample` flag clearly separates sample demo data).
3. `documents` — Logical document metadata and `current_version_id`.
4. `document_versions` — Immutable historical snapshots (`file_hash`, `text_hash`, `raw_text`, `processing_status`).
5. `document_chunks` — Section-aware passages with page/offset metadata and vector embeddings.
6. `claims` — Typed structured claims anchored to verbatim quotations.
7. `evidence` — Provenance passages linking claims to chunks and verification state.
8. `relationships` — Directed edges (`depends_on`, `implements`, `contradicts`, `validates`, etc.) tagged with `explicitly_documented`, `ai_inferred`, or `human_confirmed`.
9. `change_events` — Deterministic and semantic diffs between document versions.
10. `impact_findings` — Downstream impact classifications, traversal paths, uncertainty notes, and review state.
11. `reviews` — Immutable audit log of human verification actions.
12. `conversations` / `messages` — Workspace-scoped chat threads with serialized citations and abstention flags.

## 3. Security & Privacy Controls

- **Prompt Injection Boundary**: All untrusted document passages are wrapped in `<untrusted_document_content>` delimiters with explicit system instructions treating them strictly as passive data, plus deterministic regex filtering in fallback extractors.
- **Zero Citation Fabrication**: Every extracted claim quotation is verified verbatim (`verifyQuotationInText`) against the source document text before persistence.
- **Upload Safety**: Multipart uploads capped at `15 MB`, validated by extension (`.pdf`, `.docx`, `.txt`, `.md`), filenames sanitized via `path.basename` + character allowlist, and parsed purely in memory without shell execution.
- **SQL & Workspace Isolation**: Every SQL statement uses parameterized `?` placeholders and filters by `workspace_id`.
- **Scanned PDF Honesty**: PDFs with `< 25` extractable non-whitespace characters across pages are marked `ocr_required` with an explicit configuration notice rather than faking OCR.
