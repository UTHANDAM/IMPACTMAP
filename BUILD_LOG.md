# IMPACTMAP Build Log

- **Phase 1 — Architecture & Database**: Configured `package.json`, `metadata.json`, Tailwind v4 dark charcoal/amber theme (`Outfit`, `Plus Jakarta Sans`, `JetBrains Mono`), and SQLite relational schema (`src/server/db/database.ts`) covering all 13 entities with foreign keys and workspace isolation indexes.
- **Phase 2 — Document Intelligence & Versioning**: Built `documentProcessor.ts` supporting `.pdf` (`pdfjs-dist`), `.docx` (`mammoth`), `.txt`, and `.md`, SHA-256 hashing, duplicate detection, scanned-PDF OCR detection, and section-aware chunking.
- **Phase 3 & 4 — Embeddings, Claims & Provenance**: Implemented local 256-dim dense vector + BM25 hybrid retrieval (`embeddings.ts`), `AIProvider` abstraction (`provider.ts`) with Gemini 4 structured extraction + Ollama + deterministic fallback, and verbatim quotation validation.
- **Phase 5 & 6 — Knowledge Graph & Semantic Diff**: Built BFS graph traversal (`graphEngine.ts`) with explicit/AI-inferred/human-confirmed provenance and Myers/LCS diff + numeric unit delta detection (`diffEngine.ts`).
- **Phase 7 & 8 — Evidence-Backed Chat, Impact Analysis & Review Center**: Implemented 12-step impact pipeline (`impactEngine.ts`), abstention-capable RAG chat (`knowledgeService.ts`), and persistent human review audit workflows.
- **Phase 9 — UI & Reporting**: Built all 11 workspace views (`Overview`, `Workspaces`, `Documents`, `Claims Explorer`, `Knowledge Graph`, `Version Comparison`, `Impact Analysis`, `AI Chat`, `Review Center`, `Reports`, `Settings`) plus `EvidenceDrawer` and Markdown/PDF export.
- **Phase 10 — Testing & Verification**: Wrote `engine.test.ts` covering parsing, diffing, embeddings, prompt injection defense, workspace isolation, and end-to-end PRD v2 impact analysis.
