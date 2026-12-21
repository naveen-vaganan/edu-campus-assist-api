import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { AiService } from '../src/ai/ai.service';
import { DatabaseService } from '../src/database/database.service';
import { FALLBACK_MESSAGE_EN } from '../src/rag/fallback';

/**
 * End-to-end tests with in-memory fakes for MongoDB and Cloudflare Workers AI,
 * exercising the real controllers, validation, RAG flow and chat memory.
 */
describe('CampusAssist API (e2e, mocked DB + AI)', () => {
  let app: INestApplication;
  let vectorResults: any[] = [];
  const memory = new Map<string, any>();
  const inserted: any[] = [];
  const generateAnswer = jest.fn(async () => 'The minimum attendance is 75%.');
  let lastPipeline: any[] = [];

  const fakeDb = {
    isConnected: () => true,
    chunkedDocs: () => ({
      aggregate: (pipeline: any[]) => {
        lastPipeline = pipeline;
        return { toArray: async () => vectorResults };
      },
      insertMany: async (docs: any[]) => {
        inserted.push(...docs);
        return { insertedCount: docs.length };
      },
      countDocuments: async () => 1,
      updateMany: async () => ({ modifiedCount: 3 }),
    }),
    chatMemory: () => ({
      findOne: async ({ session_id }: any) => memory.get(session_id) ?? null,
      updateOne: async ({ session_id }: any, update: any) => {
        const doc = memory.get(session_id) ?? { session_id, turns: [] };
        doc.turns = [...doc.turns, ...update.$push.turns.$each].slice(update.$push.turns.$slice);
        memory.set(session_id, doc);
      },
      deleteOne: async ({ session_id }: any) => ({ deletedCount: memory.delete(session_id) ? 1 : 0 }),
    }),
  };

  const fakeAi = {
    embedTexts: jest.fn(async (texts: string[]) => texts.map(() => new Array(1024).fill(0.01))),
    embedQuery: jest.fn(async () => new Array(1024).fill(0.01)),
    generateAnswer,
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService)
      .useValue(fakeDb)
      .overrideProvider(AiService)
      .useValue(fakeAi)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    generateAnswer.mockClear();
    vectorResults = [];
    lastPipeline = [];
  });

  it('GET /api/health', async () => {
    const res = await request(app.getHttpServer()).get('/api/health').expect(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('POST /api/chat returns a grounded answer with citations', async () => {
    vectorResults = [
      { doc_id: 'd1', title: 'R2023 Regulations', section: '2. Attendance Requirements', page: 1, text: '75% attendance', chunk_index: 0, score: 0.83 },
    ];
    const res = await request(app.getHttpServer())
      .post('/api/chat')
      .send({ sessionId: 's1', question: 'Minimum attendance?', filters: { language: 'EN', programme: 'BE-CSE' } })
      .expect(200);
    expect(res.body).toMatchObject({ sessionId: 's1', fallback: false });
    expect(res.body.answer).toContain('75%');
    expect(res.body.citations[0]).toEqual({ docId: 'd1', title: 'R2023 Regulations', section: '2. Attendance Requirements', page: 1, score: 0.83 });
    expect(typeof res.body.latencyMs).toBe('number');
    expect(lastPipeline[0].$vectorSearch).toMatchObject({
      index: 'campus_chunks_vector_idx',
      path: 'embedding',
      numCandidates: 50,
      limit: 5,
      filter: { $and: [{ is_active: true }, { language: 'EN' }, { programme: { $in: ['BE-CSE', 'ALL'] } }] },
    });
  });

  it('POST /api/chat falls back without calling the LLM when retrieval is weak', async () => {
    vectorResults = [{ doc_id: 'd1', title: 'X', section: '', page: 1, text: 'unrelated', chunk_index: 0, score: 0.31 }];
    const res = await request(app.getHttpServer())
      .post('/api/chat')
      .send({ sessionId: 's2', question: 'What is the hostel wifi password?' })
      .expect(200);
    expect(res.body).toMatchObject({ fallback: true, answer: FALLBACK_MESSAGE_EN, citations: [] });
    expect(generateAnswer).not.toHaveBeenCalled();
  });

  it('validates the chat request body', async () => {
    await request(app.getHttpServer()).post('/api/chat').send({ sessionId: 's3' }).expect(400);
    await request(app.getHttpServer())
      .post('/api/chat')
      .send({ sessionId: 's3', question: 'hi', filters: { language: 'FR' } })
      .expect(400);
  });

  it('keeps only the last 6 messages per session and supports GET/DELETE', async () => {
    vectorResults = [{ doc_id: 'd1', title: 'T', section: 'S', page: 1, text: 'x', chunk_index: 0, score: 0.9 }];
    for (let i = 1; i <= 4; i++) {
      await request(app.getHttpServer())
        .post('/api/chat')
        .send({ sessionId: 's4', question: 'Question number ' + i + ' about attendance rules?' })
        .expect(200);
    }
    const hist = await request(app.getHttpServer()).get('/api/chat/s4').expect(200);
    expect(hist.body.turns).toHaveLength(6);
    expect(hist.body.turns[0].content).toBe('Question number 2 about attendance rules?');
    // Follow-up passes prior turns to the LLM
    const historyArg = (generateAnswer.mock.calls.at(-1) as unknown as [string, unknown[]])[1];
    expect(historyArg.length).toBe(6);

    await request(app.getHttpServer()).delete('/api/chat/s4').expect(200);
    const after = await request(app.getHttpServer()).get('/api/chat/s4').expect(200);
    expect(after.body.turns).toEqual([]);
  });

  it('POST /api/admin/documents ingests a text file and supersedes an old doc', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/admin/documents')
      .field('title', 'R2023 Regulations')
      .field('docType', 'regulation')
      .field('programme', 'BE-CSE')
      .field('regulationYear', 'R2023')
      .field('language', 'EN')
      .field('supersedesDocId', 'old-doc')
      .attach('file', Buffer.from('## 2. Attendance Requirements\nA student must earn 75% attendance.'), 'reg.md')
      .expect(201);
    expect(res.body).toMatchObject({ title: 'R2023 Regulations', isActive: true, superseded: { docId: 'old-doc', modifiedChunks: 3 } });
    expect(res.body.chunkCount).toBeGreaterThan(0);
    expect(inserted.at(-1)).toMatchObject({ doc_type: 'regulation', regulation_year: 'R2023', language: 'EN', is_active: true });
    expect(inserted.at(-1).embedding).toHaveLength(1024);
  });

  it('rejects admin upload without a file', async () => {
    await request(app.getHttpServer()).post('/api/admin/documents').field('title', 'x').expect(400);
  });

  it('PATCH /api/admin/documents/:docId/deactivate', async () => {
    const res = await request(app.getHttpServer()).patch('/api/admin/documents/d1/deactivate').expect(200);
    expect(res.body).toEqual({ docId: 'd1', isActive: false, modifiedChunks: 3 });
  });
});
