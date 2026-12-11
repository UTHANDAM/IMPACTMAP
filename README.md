# IMPACTMAP
### Evidence-Backed, Change-Aware Knowledge Intelligence System

IMPACTMAP transforms engineering documents into structured, interconnected, searchable, evidence-backed knowledge and traces how changes in one specification affect requirements, architecture decisions, APIs, database schemas, security policies, and test suites.

---

## Core Capabilities

1. **Workspace Management**: Create, rename, switch, and delete logically isolated workspaces (`workspace_id` scoped SQLite queries and foreign-key cascades).
2. **Document Intelligence**: Multi-file upload and ingestion for `.pdf`, `.docx`, `.txt`, and `.md` with SHA-256 file/text hashing, duplicate detection, section-aware chunking, and honest scanned-PDF OCR detection.
3. **Immutable Document Versioning**: Preserve every uploaded version (`v1.0`, `v2.0`, ...) with deterministic Myers/LCS diffing and numeric/temporal delta detection (e.g., `100 concurrent users` → `1,000 concurrent users`, `24 hours` → `30 minutes`).
4. **Structured Claim Extraction & Evidence Provenance**: Extract typed claims (`requirement`, `technical_decision`, `constraint`, `api_contract`, `data_model`, `security_requirement`, `performance_requirement`, `test_requirement`, etc.) anchored to verbatim quotations verified inside the source text.
5. **Knowledge Dependency Graph**: Interactive bounded neighborhood SVG graph distinguishing `Explicitly Documented`, `Human-Confirmed`, and `AI-Inferred` edges with zoom/pan and provenance inspection.
6. **Change Impact Analysis**: 12-step graph-traversal + hybrid retrieval pipeline distinguishing `confirmed_conflict`, `missing_validation`, `outdated_reference`, `potential_impact`, and `insufficient_evidence`.
7. **Evidence-Backed AI Chat**: Multi-document RAG with hybrid vector + lexical retrieval, clickable passage citations, thread persistence, and strict abstention when evidence is insufficient.
8. **Human Review Center**: Persistent verification queue (`Confirm`, `Reject`, `Edit`, `Investigate`, `Needs Verification`) with full audit log.
9. **Analytics, Reports & Evaluation**: Real SQLite dashboard metrics, Markdown (`.md`) & PDF (`.pdf`) report export, and a live evaluation benchmark suite.

---

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:3000`. On first launch, IMPACTMAP initializes the SQLite database (`./data/impactmap.db`) and seeds the **Engineering Knowledge Base** sample workspace (`7` baseline software engineering documents).

### Running Tests & Production Build

```bash
npm test
npm run lint
npm run build
npm start
```

---

## Environment Variables

See `.env.example`:
- `GEMINI_API_KEY`: Optional server-side Gemini API key (`gemini-4-hydrogen` + `gemini-embedding-2`). Never exposed to client code. When omitted or quota-limited, IMPACTMAP gracefully falls back to deterministic rule extraction and local 256-dim dense vector embeddings.
- `AI_PROVIDER`: `gemini` | `ollama` | `deterministic`
- `OLLAMA_BASE_URL` / `OLLAMA_MODEL`: Optional local Ollama endpoint.
- `SQLITE_DB_PATH`: Path to persistent SQLite file (default `./data/impactmap.db`).
