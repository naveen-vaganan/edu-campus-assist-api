/**
 * Offline evaluation runner for CampusAssist.
 *
 * Usage:
 *   npm run start            # in another terminal (API must be running with Atlas + Cloudflare configured)
 *   npm run eval             # defaults to http://localhost:8080
 *   API_BASE_URL=https://campus-assist-api-xxxx.run.app npm run eval
 *
 * For each question it calls POST /api/chat and checks:
 *   - fallback behaviour matches expectFallback
 *   - citation hit: some citation title contains expectedDocTitleContains
 *   - keyword hit: answer contains at least one expectedAnswerKeywords entry
 * Prints a summary (fallback accuracy, citation hit rate, keyword hit rate, average latency).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

interface EvalQuestion {
  id: string;
  language: 'EN' | 'TA';
  question: string;
  filters?: Record<string, string>;
  expectFallback: boolean;
  expectedDocTitleContains: string;
  expectedAnswerKeywords: string[];
}

interface ChatResponse {
  sessionId: string;
  answer: string;
  fallback: boolean;
  citations: Array<{ docId: string; title: string; section: string; page: number; score: number }>;
  latencyMs: number;
}

async function main(): Promise<void> {
  const baseUrl = (process.env.API_BASE_URL ?? 'http://localhost:8080').replace(/\/$/, '');
  const file = join(__dirname, 'questions.json');
  const { questions } = JSON.parse(readFileSync(file, 'utf8')) as { questions: EvalQuestion[] };

  let fallbackOk = 0;
  let citationChecks = 0;
  let citationHits = 0;
  let keywordChecks = 0;
  let keywordHits = 0;
  let totalLatency = 0;

  console.log(`Evaluating ${questions.length} questions against ${baseUrl}\n`);

  for (const q of questions) {
    const sessionId = `eval-${q.id}-${Date.now()}`;
    try {
      const res = await fetch(`${baseUrl}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, question: q.question, filters: q.filters ?? {} }),
      });
      if (!res.ok) {
        console.log(`[${q.id}] HTTP ${res.status}: ${await res.text()}`);
        continue;
      }
      const data = (await res.json()) as ChatResponse;
      totalLatency += data.latencyMs;

      const fbOk = data.fallback === q.expectFallback;
      if (fbOk) fallbackOk++;

      let cite = '-';
      if (!q.expectFallback && q.expectedDocTitleContains) {
        citationChecks++;
        const hit = data.citations.some((c) => c.title.toLowerCase().includes(q.expectedDocTitleContains.toLowerCase()));
        if (hit) citationHits++;
        cite = hit ? 'hit' : 'miss';
      }

      let kw = '-';
      if (!q.expectFallback && q.expectedAnswerKeywords.length) {
        keywordChecks++;
        const answer = data.answer.toLowerCase();
        const hit = q.expectedAnswerKeywords.some((k) => answer.includes(k.toLowerCase()));
        if (hit) keywordHits++;
        kw = hit ? 'hit' : 'miss';
      }

      const topScore = data.citations[0]?.score ?? null;
      console.log(
        `[${q.id}] ${q.language} fallback=${data.fallback} (expected ${q.expectFallback}) ${fbOk ? 'OK ' : 'BAD'} | citation=${cite} | keywords=${kw} | topScore=${topScore} | ${data.latencyMs}ms`,
      );
      console.log(`      Q: ${q.question}`);
      console.log(`      A: ${data.answer.replace(/\n/g, ' ').slice(0, 220)}`);
    } catch (err) {
      console.log(`[${q.id}] request failed: ${(err as Error).message}`);
    } finally {
      await fetch(`${baseUrl}/api/chat/${sessionId}`, { method: 'DELETE' }).catch(() => undefined);
    }
  }

  const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : 'n/a');
  console.log('\n===== Summary =====');
  console.log(`Fallback accuracy : ${fallbackOk}/${questions.length} (${pct(fallbackOk, questions.length)})`);
  console.log(`Citation hit rate : ${citationHits}/${citationChecks} (${pct(citationHits, citationChecks)})`);
  console.log(`Keyword hit rate  : ${keywordHits}/${keywordChecks} (${pct(keywordHits, keywordChecks)})`);
  console.log(`Average latency   : ${Math.round(totalLatency / Math.max(questions.length, 1))} ms`);
}

void main();
