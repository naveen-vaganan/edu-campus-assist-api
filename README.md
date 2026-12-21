# edu-campus-assist-api

Backend for **CampusAssist** — a Retrieval-Augmented Generation (RAG) based intelligent helpdesk for academic institutions
(8th Semester BE-CSE final-year project, Al-Ameen Engineering College, Erode).

NestJS (TypeScript) API that ingests college documents (PDF / DOCX / TXT / MD), chunks and embeds them into
MongoDB Atlas Vector Search, and answers student questions grounded in those documents with citations, in English or Tamil.

The frontend lives in a separate repo: [`edu-campus-assist-web`](https://github.com/naveen-vaganan/edu-campus-assist-web) (Next.js).

## Stack

| Layer | Choice |
| --- | --- |
| API | NestJS 11 (TypeScript), Node 20 |
| Database & vector search | MongoDB Atlas M0 — `chunked_docs`, `chat_memory` |
| Embeddings | Cloudflare Workers AI `@cf/baai/bge-m3` (1024 dims, cosine) |
| Answer LLM | Cloudflare Workers AI `@cf/qwen/qwen3-30b-a3b-fp8` |
| Hosting | GCP Cloud Run (`campus-assist-api`, Always Free tier) |
| CI/CD | Azure Pipelines → GCP Artifact Registry → Cloud Run |

## Project layout

```
src/
├── main.ts                  # global prefix /api, validation pipe, CORS, PORT (default 8080)
├── app.module.ts
├── config/configuration.ts  # typed env config
├── common/types.ts
├── database/                # MongoClient, chunked_docs + chat_memory, graceful start without MONGODB_URI
├── ai/                      # Cloudflare Workers AI via openai SDK: embedTexts(), generateAnswer()
├── ingestion/               # parsers, cleaning, heading detection, structure-aware chunking, indexing
├── rag/                     # $vectorSearch, metadata pre-filter, fallback, grounded prompt
├── chat/                    # POST /api/chat, GET/DELETE /api/chat/:sessionId, chat memory
├── admin/                   # POST/GET /api/admin/documents, PATCH /api/admin/documents/:docId/deactivate
└── health/                  # GET /api/health
sample-docs/                 # 3 sample college documents (EN regulations PDF/MD, EN fee circular DOCX/TXT, TA FAQ DOCX/TXT)
eval/                        # questions.json (15 EN+TA questions) + run-eval.ts
atlas/vector-search-index.json
```

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | `{ status: "ok", timestamp, database }` |
| POST | `/api/chat` | Ask a question |
| GET | `/api/chat/:sessionId` | Session history (last `CHAT_MEMORY_MAX_TURNS` messages) |
| DELETE | `/api/chat/:sessionId` | Clear a session ("New Chat") |
| POST | `/api/admin/documents` | Upload + index a document (multipart) |
| GET | `/api/admin/documents` | List indexed documents with chunk counts and status |
| PATCH | `/api/admin/documents/:docId/deactivate` | Mark all chunks of a document inactive |

### POST /api/chat

Request:
```json
{
  "sessionId": "browser-generated-uuid",
  "question": "What is the minimum attendance required to write the semester exam?",
  "filters": { "language": "EN", "programme": "BE-CSE", "regulationYear": "R2023", "docType": "regulation" }
}
```
`filters` is optional. `language` is `EN` or `TA`.

Response:
```json
{
  "sessionId": "browser-generated-uuid",
  "answer": "A student must earn a minimum of 75% attendance ...",
  "fallback": false,
  "citations": [
    { "docId": "…", "title": "R2023 Academic Regulations", "section": "2. Attendance Requirements", "page": 1, "score": 0.8123 }
  ],
  "latencyMs": 1430
}
```

If no chunks are retrieved or the best similarity score is below `RAG_SIMILARITY_THRESHOLD` (default 0.55),
the LLM is **not** called and the API returns `fallback: true` with
`"I couldn't find this in the college documents. Please check with the department or college office."`
(Tamil version when the question is in Tamil or `filters.language = "TA"`).

### POST /api/admin/documents

`multipart/form-data` fields: `file` (required), `title`, `docType` (regulation | syllabus | circular | fee | timetable | faq | other),
`programme` (e.g. BE-CSE, UG, ALL), `regulationYear` (e.g. R2023), `language` (EN | TA), optional `supersedesDocId`.
When `supersedesDocId` is given, all chunks of that older document are set to `is_active: false`.

```bash
curl -X POST http://localhost:8080/api/admin/documents \
  -F "file=@sample-docs/r2023-attendance-assessment-regulations-en.pdf" \
  -F "title=R2023 Academic Regulations" -F "docType=regulation" \
  -F "programme=BE-CSE" -F "regulationYear=R2023" -F "language=EN"
```
Response: `{ docId, title, chunkCount, isActive, createdAt, superseded? }`

## Local setup

Requirements: Node.js 20+, and **poppler-utils** for best PDF extraction (Tamil PDFs especially):

```bash
sudo apt-get install -y poppler-utils     # Debian/Ubuntu
# macOS: brew install poppler
```
Without poppler the API falls back to `pdf-parse`, which works for English PDFs but can garble Tamil text.

```bash
npm ci
cp .env.example .env        # fill MONGODB_URI, CF_ACCOUNT_ID, CF_API_TOKEN
npm run start:dev           # http://localhost:8080/api/health
```

Then upload the sample documents (Admin tab in the web app, or curl as above):

| File | title | docType | programme | regulationYear | language |
| --- | --- | --- | --- | --- | --- |
| `sample-docs/r2023-attendance-assessment-regulations-en.pdf` (or `.md`) | R2023 Academic Regulations | regulation | BE-CSE | R2023 | EN |
| `sample-docs/fee-exam-circular-en.docx` (or `.txt`) | Fee & Exam Circular Nov 2026 | fee | ALL | ALL | EN |
| `sample-docs/student-helpdesk-faq-ta.docx` (or `.txt`) | Student Helpdesk FAQ (Tamil) | faq | ALL | ALL | TA |

The sample documents are fictional samples written for testing, not official college circulars.

### Scripts

| Script | What it does |
| --- | --- |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run compiled app |
| `npm run start:dev` | Watch mode |
| `npm run typecheck` | TypeScript check including tests and eval |
| `npm test` | Unit tests + e2e tests (MongoDB and Cloudflare are mocked) |
| `npm run eval` | Run the offline EN/TA evaluation against a running API |

## MongoDB Atlas setup

1. Create a free **M0** cluster, a database user, and allow network access (Cloud Run egress IPs are dynamic, so use `0.0.0.0/0` for the project).
2. Put the connection string in `MONGODB_URI`. The app uses the database `campus_assist` and creates the collections and plain indexes on startup.
3. Create the vector index: Atlas UI → **Atlas Search** → **Create Search Index** → **Atlas Vector Search** → **JSON Editor**,
   database `campus_assist`, collection `chunked_docs`, index name `campus_chunks_vector_idx`, and paste the `definition` from
   [`atlas/vector-search-index.json`](atlas/vector-search-index.json):

```json
{
  "fields": [
    { "type": "vector", "path": "embedding", "numDimensions": 1024, "similarity": "cosine" },
    { "type": "filter", "path": "is_active" },
    { "type": "filter", "path": "language" },
    { "type": "filter", "path": "programme" },
    { "type": "filter", "path": "regulation_year" },
    { "type": "filter", "path": "doc_type" }
  ]
}
```

Retrieval uses `$vectorSearch` with `numCandidates: 50`, `limit: 5`, and a pre-filter of `is_active: true` plus the user's filters.
Documents tagged programme / regulation `ALL` (college-wide circulars and FAQs) still match when a student filters by a specific programme or regulation.

## Cloudflare Workers AI setup

1. Create a free Cloudflare account (no card needed).
2. Dashboard → copy your **Account ID**.
3. **My Profile → API Tokens → Create Token → "Workers AI" template** → copy the token.
4. Set `CF_ACCOUNT_ID` and `CF_API_TOKEN`.

The backend calls the OpenAI-compatible endpoint
`https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1` with the `openai` SDK.
Free tier: 10,000 Neurons/day shared by embeddings and generation.
The embedding model is pinned by `CF_EMBEDDING_MODEL` and used for both indexing and queries; if you change it,
re-index all documents and make sure the Atlas index `numDimensions` matches `CF_EMBEDDING_DIMENSIONS`.

## RAG details

- **Chunking:** text is cleaned (whitespace, control characters, repeated headers/footers and page numbers), split into sections at detected headings
  (markdown headings, numbered clauses like `2. Attendance Requirements`, `R7.`, `கேள்வி 3:`), small sections are merged, and long sections are split with
  `RecursiveCharacterTextSplitter` on paragraphs → lines → sentences. Target ~2000 chars (~500 tokens) with ~300 chars (~15%) overlap.
  Each chunk stores `section` and the `page` where it starts.
- **Chunk document:** `{ doc_id, title, doc_type, programme, regulation_year, language, section, page, chunk_index, text, embedding, is_active, created_at }`.
- **Grounded prompt:** answer only from the retrieved context, reply in the student's language, cite document/section/page via the structured `citations` array,
  and add a reminder to verify with the college office for fee / exam-eligibility questions.
- **Chat memory:** `chat_memory` keeps the last `CHAT_MEMORY_MAX_TURNS` messages (default 6) per `sessionId`. Short follow-up questions are embedded together with the previous user question.
- **Logging:** every chat logs retrieved chunk IDs, scores, fallback flag and latency (JSON lines).

## Evaluation

```bash
npm run start            # terminal 1
npm run eval             # terminal 2 (API_BASE_URL=... for a deployed API)
```
Reports fallback accuracy, citation hit rate, keyword hit rate and average latency over the 15 questions in `eval/questions.json`.

## Docker

```bash
docker build -t campus-assist-api .
docker run --rm -p 8080:8080 --env-file .env campus-assist-api
```
Multi-stage build on `node:20-alpine`, includes `poppler-utils`, runs as a non-root user, listens on port 8080 (Cloud Run default).

## Azure Pipelines CI/CD

`azure-pipelines.yml` runs on every push / PR to `main`:

1. **Build & Test** — `npm ci`, typecheck, build, tests.
2. **Build & Push Image** (main only) — Docker build, push `campus-assist-api:<BuildId>` and `:latest` to GCP Artifact Registry.
3. **Deploy to Cloud Run** — `gcloud run deploy campus-assist-api` (scale to zero, max 2 instances, 512Mi).
4. **Clean up old images** — deletes Artifact Registry image versions older than the latest 2 (never the one currently deployed), keeping storage under the 0.5 GB Always Free limit.

### One-time GCP setup
```bash
gcloud services enable run.googleapis.com artifactregistry.googleapis.com
gcloud artifacts repositories create campus-assist --repository-format=docker --location=<REGION>
gcloud iam service-accounts create azure-campus-assist-deployer
# grant: Artifact Registry Writer, Cloud Run Admin, Service Account User (on the Cloud Run runtime service account)
gcloud iam service-accounts keys create gcp-sa.json --iam-account=azure-campus-assist-deployer@<PROJECT>.iam.gserviceaccount.com
```

### Variable group `campus-assist-api` (Azure DevOps → Pipelines → Library)
| Variable | Secret | Example / default |
| --- | --- | --- |
| `GCP_PROJECT_ID` | no | your GCP project id |
| `GCP_REGION` | no | `asia-south1` |
| `GCP_AR_REPO` | no | `campus-assist` |
| `GCP_SA_KEY` | yes | contents of `gcp-sa.json` |
| `MONGODB_URI` | yes | Atlas connection string |
| `CF_ACCOUNT_ID` | no | Cloudflare account id |
| `CF_API_TOKEN` | yes | Workers AI token |
| `MONGODB_DB_NAME` | no | `campus_assist` |
| `CF_EMBEDDING_MODEL` | no | `@cf/baai/bge-m3` |
| `CF_LLM_MODEL` | no | `@cf/qwen/qwen3-30b-a3b-fp8` |
| `RAG_SIMILARITY_THRESHOLD` | no | `0.55` |
| `RAG_TOP_K` | no | `5` |
| `RAG_NUM_CANDIDATES` | no | `50` |
| `CHAT_MEMORY_MAX_TURNS` | no | `6` |
| `USE_SECRET_MANAGER` | no | optional `true` to read `MONGODB_URI` / `CF_API_TOKEN` from GCP Secret Manager instead |

Set every non-secret value listed above (empty values fall back to defaults in the app, but undefined pipeline variables are passed through literally).

Create the variable group, then **Pipelines → New pipeline → GitHub → edu-campus-assist-api → Existing azure-pipelines.yml**, and authorize the pipeline to use the variable group.
To stay in the GCP Always Free tier, keep max instances low (already 2) and set a budget alert.

## Out of scope for v1
Authentication / access control, `full_docs` summarisation router, OCR for scanned PDFs, long-term user memory.
