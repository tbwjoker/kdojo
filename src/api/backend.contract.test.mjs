import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { extname } from 'node:path';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !extname(specifier)) {
      return nextResolve(new URL(`${specifier}.ts`, context.parentURL).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const { backend } = await import('./backend.ts');

test('情绪练习 Tauri 契约：匿名题号、直接日期、空 note、limit 和返回值', async () => {
  const calls = [];
  const outcome = {
    horizon: 5, l0: 10, l5: 10, actual: 'down', correct: true,
    premium5: null, maxBoard5: 4, limitDown5: 3.2,
    rule: '未来5日涨停家数均值 > T0 涨停家数 为升温',
  };
  const record = { id: 7, date: '2026-11-02', phase: 'ice', forecast: 'down', note: '', createdAt: '2026-11-26T08:00:00Z', outcome };
  const question = { quizId: 'opaque-id', history: [{ nLimitUp: 10, brokenRate: null, maxBoard: 2, ydayLimitupRet: null }] };
  const stats = { total: 1, evaluated: 1, correct: 1, accuracy: 1, ciLow: 0.2065, ciHigh: 1, baselineUp: 0, baselineDown: 1, baseline: 1, edge: 0, verdict: 'insufficient', byPhase: [], byForecast: {} };
  const responses = { sentiment_quiz_random: question, sentiment_quiz_add: record, sentiment_quiz_list: [record], sentiment_quiz_stats: stats };
  globalThis.window = { __TAURI_INTERNALS__: { invoke: async (command, args) => { calls.push({ command, args }); return responses[command]; } } };
  assert.deepEqual(await backend.sentimentQuizRandom(), question);
  const input = { date: record.date, phase: 'ice', forecast: 'down', note: '' };
  assert.deepEqual(await backend.sentimentQuizAdd(input), record);
  const blindInput = { quizId: question.quizId, phase: 'repair', forecast: 'up', note: '溢价改善' };
  assert.deepEqual(await backend.sentimentQuizAdd(blindInput), record);
  assert.deepEqual(await backend.sentimentQuizList(), [record]);
  await backend.sentimentQuizList(0);
  await backend.sentimentQuizList(20);
  assert.deepEqual(await backend.sentimentQuizStats(), stats);
  assert.deepEqual(calls, [
    { command: 'sentiment_quiz_random', args: {} },
    { command: 'sentiment_quiz_add', args: input },
    { command: 'sentiment_quiz_add', args: blindInput },
    { command: 'sentiment_quiz_list', args: {} },
    { command: 'sentiment_quiz_list', args: { limit: 0 } },
    { command: 'sentiment_quiz_list', args: { limit: 20 } },
    { command: 'sentiment_quiz_stats', args: {} },
  ]);
});

test('情绪练习 mock：匿名、保存后揭晓、重复日期、实时统计、未评估及打卡隔离', async () => {
  const storage = new Map();
  globalThis.window = {
    location: { search: '' }, setTimeout,
    localStorage: { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  };
  const initial = await backend.sentimentQuizStats();
  assert.equal(initial.total, 36);
  assert.equal(initial.evaluated, 36);
  const checkins = await backend.phaseCheckins();
  const question = await backend.sentimentQuizRandom();
  assert.deepEqual(Object.keys(question).sort(), ['history', 'quizId']);
  assert.equal(question.history.length, 20);
  for (const point of question.history) {
    assert.deepEqual(Object.keys(point).sort(), ['brokenRate', 'maxBoard', 'nLimitUp', 'ydayLimitupRet']);
  }
  const input = { quizId: question.quizId, phase: 'repair', forecast: 'up', note: '指标改善，记录判断依据' };
  const saved = await backend.sentimentQuizAdd(input);
  assert.equal(saved.note, input.note);
  assert.equal(saved.reveal.windowData[saved.reveal.anchorIndex].date, saved.date);
  const future = saved.reveal.windowData.slice(saved.reveal.anchorIndex + 1, saved.reveal.anchorIndex + 6);
  assert.equal(future.length, 5);
  assert.equal(saved.outcome.l5, future.reduce((sum, day) => sum + day.nLimitUp, 0) / 5);
  assert.equal(saved.outcome.correct, saved.outcome.l5 > saved.outcome.l0);
  assert.equal(saved.outcome.maxBoard5, Math.max(...future.map((day) => day.maxBoard)));
  assert.equal((await backend.sentimentQuizAdd(input)).id, saved.id);
  assert.equal((await backend.sentimentQuizStats()).total, initial.total + 1);
  await assert.rejects(backend.sentimentQuizAdd({ ...input, forecast: 'down' }), /已保存/);
  const repeated = await backend.sentimentQuizAdd({ date: saved.date, phase: 'ice', forecast: 'down', note: '' });
  assert.notEqual(repeated.id, saved.id);
  assert.equal(repeated.outcome.correct, !saved.outcome.correct);
  assert.equal((await backend.sentimentQuizList(1))[0].id, repeated.id);
  assert.deepEqual(await backend.sentimentQuizList(0), []);
  await assert.rejects(backend.sentimentQuizList(10001));
  await assert.rejects(backend.sentimentQuizAdd({ ...input, quizId: 'expired' }), /失效/);
  await assert.rejects(backend.sentimentQuizAdd({ ...input, forecast: 'flat' }), /预判/);
  const meta = await backend.getMeta();
  const unavailable = await backend.sentimentQuizAdd({ date: meta.dailyRange[1], phase: 'climax', forecast: 'up', note: '没有未来数据' });
  assert.equal(unavailable.outcome, null);
  const stats = await backend.sentimentQuizStats();
  const records = await backend.sentimentQuizList();
  const evaluated = records.filter((row) => row.outcome);
  assert.equal(stats.total, initial.total + 3);
  assert.equal(stats.evaluated, initial.evaluated + 2);
  assert.equal(stats.correct, evaluated.filter((row) => row.outcome.correct).length);
  assert.equal(stats.baselineUp, evaluated.filter((row) => row.outcome.actual === 'up').length / evaluated.length);
  assert.equal(stats.baseline, Math.max(stats.baselineUp, stats.baselineDown));
  assert.equal(stats.edge, stats.accuracy - stats.baseline);
  assert.ok(stats.ciLow <= stats.accuracy && stats.ciHigh >= stats.accuracy);
  assert.equal(stats.byForecast.up.count + stats.byForecast.down.count, stats.total);
  for (const group of stats.byPhase) {
    const rows = evaluated.filter((row) => row.phase === group.phase);
    assert.equal(group.count, records.filter((row) => row.phase === group.phase).length);
    assert.equal(group.evaluated, rows.length);
    assert.equal(group.forecastAccuracy, rows.filter((row) => row.outcome.correct).length / rows.length);
    assert.equal(group.upRate, rows.filter((row) => row.outcome.actual === 'up').length / rows.length);
  }
  assert.deepEqual(await backend.phaseCheckins(), checkins);
  const persisted = JSON.parse(storage.get('kdojo_mock_sentiment_quiz_v1'));
  assert.ok(persisted.every((row) => !('outcome' in row) && !('reveal' in row)));
  persisted[persisted.length - 1].date = saved.date;
  storage.set('kdojo_mock_sentiment_quiz_v1', JSON.stringify(persisted));
  assert.ok((await backend.sentimentQuizList(1))[0].outcome);
  storage.set('kdojo_mock_sentiment_quiz_v1', '[]');
  const empty = await backend.sentimentQuizStats();
  assert.equal(empty.verdict, 'insufficient');
  assert.equal(empty.accuracy, null);
  assert.equal(empty.baseline, null);
  assert.equal(empty.total, 0);
});

test('Tauri 参数保留 false/null，settings 只发送白名单字段', async () => {
  const calls = [];
  globalThis.window = {
    __TAURI_INTERNALS__: {
      invoke: async (command, args) => {
        calls.push({ command, args });
        return { ok: true, saved: true };
      },
    },
  };

  const asOf = '2026-11-20 14:59:59';
  await backend.getLadder('2026-11-20', false, asOf);
  await backend.getThemes('2026-11-20', asOf);
  await backend.mistakesList(false);
  await backend.mistakeReview(42, false);
  await backend.coachReview([42], true);
  await backend.coachReview([42], false);
  await backend.coachReview([42]);
  await backend.coachHistory(2);
  await backend.poolBaseline('daily', 'limitup');
  await backend.poolBaseline('minute', 'surge5');
  assert.deepEqual(calls, [
    { command: 'get_ladder', args: { date: '2026-11-20', revealReasons: false, asOf } },
    { command: 'get_themes', args: { date: '2026-11-20', asOf } },
    { command: 'mistakes_list', args: { due: false } },
    { command: 'mistake_review', args: { id: 42, correct: false } },
    { command: 'coach_review', args: { entryIds: [42], refresh: true } },
    { command: 'coach_review', args: { entryIds: [42], refresh: false } },
    { command: 'coach_review', args: { entryIds: [42] } },
    { command: 'coach_history', args: { limit: 2 } },
    { command: 'pool_baseline', args: { mode: 'daily', pool: 'limitup' } },
    { command: 'pool_baseline', args: { mode: 'minute', pool: 'surge5' } },
  ]);

  await backend.setSettings({
    dataDir: null,
    theme: 'light',
    apiKey: 'synthetic-field-that-must-be-dropped',
    extra: true,
    coach: { enabled: false, apiKey: 'synthetic-field-that-must-be-dropped', key: 'discard' },
  });
  assert.deepEqual(calls.at(-1), {
    command: 'set_settings',
    args: { patch: { dataDir: null, theme: 'light', coach: { enabled: false } } },
  });
});

test('新闻 ID 保持字符串，journalId 与复习 ID 保持数字，返回字段不丢失', async () => {
  const newsId = '9007199254740993';
  const marker = { id: newsId, time: '2026-11-20 09:45:17', t: 1795139117000 };
  const answer = {
    journalId: 42,
    correctIds: [newsId],
    pickedCorrect: [newsId],
    falsePicks: [],
    directionCorrect: true,
    actualPct: 10,
    minute: { bars: [], markers: [marker] },
  };
  const recent = {
    id: 42, quizId: 'quiz', date: '2026-11-20', code: '000001.SZ',
    hit: true, precision: 1, directionCorrect: true, createdAt: '2026-11-25T08:00:00Z',
  };
  const history = [{ key: '42', entryIds: [42], model: 'test', markdown: 'review', createdAt: recent.createdAt }];
  const responses = {
    news_quiz_answer: answer,
    news_stats: { quizzes: 1, hitRate: 1, precision: 1, directionAccuracy: 1, recent: [recent] },
    coach_history: history,
    coach_has_key: false,
    coach_set_key: { ok: true, saved: false },
    mistake_review: { stage: 0, dueDate: '2026-11-26', lastReviewedAt: null },
    get_meta: { extras: { themes: null, news: null, error: 'fixture error' } },
    journal_stats: {
      calibration: [{ confidence: 1, count: 0, evaluated: 0, correct: 0, accuracy: null }],
      assessment: {
        comprehensive: {
          count: 100,
          evaluated: 100,
          correct: 55,
          accuracy: 0.55,
          ciLow: 0.452,
          ciHigh: 0.644,
          baselineBull: 0.48,
          baselineBear: 0.52,
          baseline: 0.52,
          edge: 0.03,
          verdict: 'unclear',
          avgSignedRet: 0.42,
          avgBullRet: 0.35,
        },
        special: { count: 0, evaluated: 0, correct: 0, accuracy: null },
      },
    },
    pool_baseline: { samples: 12000, upRate: 0.47, baseline: 0.53 },
    random_quiz: { quizId: 'q1', mode: 'minute', code: '601127.SH', date: '2026-11-20', startTime: '10:15' },
    journal_outcome: {
      available: true,
      nextDate: '2026-11-21',
      entryPrice: 10.0,
      executionTime: '15:00',
      nextOpen: 10.02,
      nextClose: 10.03,
      nextOpenRet: 0.2,
      nextCloseRet: 0.3,
      correct: false,
      legacyCorrect: true,
      scoring: 'v2',
      thresholdPct: 0.5,
      signedRet: 0.3,
    },
  };
  const calls = [];
  globalThis.window = {
    __TAURI_INTERNALS__: {
      invoke: async (command, args) => {
        calls.push({ command, args });
        return responses[command];
      },
    },
  };

  assert.deepEqual(await backend.newsQuizAnswer({ quizId: 'quiz', picks: [newsId], direction: 'up', strength: 3 }), answer);
  assert.deepEqual(calls[0], {
    command: 'news_quiz_answer',
    args: { quizId: 'quiz', picks: [newsId], direction: 'up', strength: 3, note: undefined },
  });
  assert.deepEqual(await backend.newsStats(), responses.news_stats);
  assert.deepEqual(await backend.coachHistory(), history);
  assert.equal(await backend.coachHasKey(), false);
  assert.deepEqual(await backend.coachSetKey(''), responses.coach_set_key);
  assert.deepEqual(await backend.mistakeReview(42, false), responses.mistake_review);
  assert.deepEqual(await backend.getMeta(), responses.get_meta);
  assert.deepEqual(await backend.journalStats(), responses.journal_stats);
  assert.deepEqual(await backend.poolBaseline('minute', 'surge5'), responses.pool_baseline);
  assert.deepEqual(await backend.randomQuiz({ mode: 'minute', pool: 'surge5' }), responses.random_quiz);
  assert.deepEqual(await backend.journalOutcome(42), responses.journal_outcome);
});

test('mock 与真实契约一致：15:00 边界、题目字段、标记、统计和单次提交', async () => {
  const storage = new Map();
  globalThis.window = {
    location: { search: '' },
    setTimeout,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  };
  const date = '2026-11-20';
  const before = await backend.getLadder(date, true, `${date} 14:59:59`);
  assert.ok(before.length > 0);
  assert.ok(before.every((stock) => !('plates' in stock) && !('reason' in stock)));
  assert.deepEqual(await backend.getThemes(date, `${date} 14:59:59`), []);
  assert.deepEqual(await backend.getThemes(date, '2026-11-19 15:00:00'), []);
  const closed = await backend.getLadder(date, true, `${date} 15:00:00`);
  assert.ok(closed.some((stock) => stock.plates?.length && stock.reason));
  const hidden = await backend.getLadder(date, false, `${date} 15:00:00`);
  assert.ok(hidden.some((stock) => stock.plates?.length));
  assert.ok(hidden.every((stock) => !stock.reason && stock.plates?.every((plate) => !plate.reason)));
  assert.ok((await backend.getThemes(date, `${date} 15:00:00`)).length > 0);

  const quiz = await backend.newsQuizRandom('surge');
  assert.ok(quiz.items.every((item) => /^\d+$/.test(item.id) && !('level' in item)));
  const input = { quizId: quiz.quizId, picks: [quiz.items[0].id], direction: 'up', strength: 3 };
  const answer = await backend.newsQuizAnswer(input);
  assert.equal(typeof answer.journalId, 'number');
  assert.equal(answer.minute.markers.length, quiz.items.length);
  assert.ok(answer.minute.markers.every((marker) => marker.t === Date.parse(`${marker.time.replace(' ', 'T')}+08:00`)));
  await assert.rejects(backend.newsQuizAnswer(input), /已过期/);
  const stats = await backend.newsStats();
  assert.equal(stats.recent.at(-1).id, answer.journalId);
  const entries = (await backend.journalList()).filter((entry) => entry.mode === 'news');
  const selected = entries.reduce((total, entry) => total + entry.picks.length, 0);
  const correct = entries.reduce((total, entry) => total + entry.picks.filter((id) => entry.correctIds.includes(id)).length, 0);
  assert.equal(stats.precision, correct / selected);
  await backend.journalDelete(answer.journalId);
  assert.equal((await backend.newsStats()).quizzes, stats.quizzes - 1);

  await backend.setSettings({ coach: { enabled: true, baseUrl: 'https://example.invalid/v1', model: 'test' } });
  await backend.setSettings({ coach: { enabled: false } });
  assert.equal((await backend.getSettings()).coach.model, 'test');
  await backend.setSettings({ coach: { enabled: true } });
  assert.deepEqual(await backend.coachSetKey('synthetic-mock-only'), { ok: true, saved: true });
  const entryIds = [entries[1].id];
  const initial = await backend.coachReview(entryIds);
  assert.deepEqual(await backend.coachReview(entryIds), initial);
  await backend.coachReview(entryIds, true);
  const history = await backend.coachHistory(1);
  assert.equal(history.length, 1);
  assert.deepEqual(history[0].entryIds, entryIds);
  assert.equal((await backend.coachHistory()).filter((item) => item.key === history[0].key).length, 1);
  assert.ok([...storage.values()].every((value) => !value.includes('synthetic-mock-only')));
});

test('v0.6 mock 契约：题池基线、可买性、评分门槛及统计分母', async () => {
  const storage = new Map();
  globalThis.window = {
    location: { search: '' },
    setTimeout,
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  };

  // 1) pool_baseline for daily & minute valid pools
  for (const pool of ['all', 'limitup', 'broken', 'first_board', 'board2plus']) {
    const b = await backend.poolBaseline('daily', pool);
    assert.ok(b.samples > 0, `daily ${pool} should have samples`);
    assert.ok(b.upRate > 0 && b.upRate < 1);
    assert.equal(b.baseline, Math.max(b.upRate, 1 - b.upRate));
  }
  for (const pool of ['all', 'surge5', 'relay', 'relay_surge']) {
    const b = await backend.poolBaseline('minute', pool);
    assert.ok(b.samples > 0, `minute ${pool} should have samples`);
    assert.ok(b.upRate > 0 && b.upRate < 1);
    assert.equal(b.baseline, Math.max(b.upRate, 1 - b.upRate));
  }

  // 2) Minute legacy pools reject; valid minute pools return HH:MM startTime
  for (const legacy of ['limitup', 'broken', 'first_board', 'board2plus']) {
    await assert.rejects(backend.randomQuiz({ mode: 'minute', pool: legacy }), /泄漏当日结果/);
    await assert.rejects(backend.poolBaseline('minute', legacy), /泄漏当日结果/);
  }
  const qAll = await backend.randomQuiz({ mode: 'minute', pool: 'all' });
  assert.equal(qAll.startTime, '09:30');
  const qRelay = await backend.randomQuiz({ mode: 'minute', pool: 'relay' });
  assert.equal(qRelay.startTime, '09:30');
  const qSurge = await backend.randomQuiz({ mode: 'minute', pool: 'surge5' });
  assert.match(qSurge.startTime, /^\d{2}:\d{2}$/);
  const qDaily = await backend.randomQuiz({ mode: 'daily', pool: 'limitup' });
  assert.equal(qDaily.startTime, undefined);

  // 3) Journal stats: assessment, Wilson CI, baseline, edge, all verdicts & legacy pool excluded from assessment
  const st = await backend.journalStats();
  assert.ok(st.assessment?.comprehensive && st.assessment?.special);
  const comp = st.assessment.comprehensive;
  assert.ok(comp.evaluated >= 30);
  assert.equal(comp.verdict, 'better');
  assert.ok(comp.ciLow > comp.baseline);
  assert.ok(Math.abs(comp.edge - (comp.accuracy - comp.baseline)) < 1e-9);
  assert.ok(comp.baseline >= 0.45 && comp.baseline <= 0.6);

  // Legacy minute pools exist in byPool (matching backend `<pool> · 旧题池（含结果信息）` key) and are excluded from assessment
  const legacyKeys = Object.keys(st.byPool).filter((k) => k.includes('旧题池'));
  assert.ok(legacyKeys.length > 0, 'legacy minute pool entries should be separated in byPool');
  const legacyCount = legacyKeys.reduce((s, k) => s + st.byPool[k].count, 0);
  const dailyMinuteCount = (st.byMode.daily?.count ?? 0) + (st.byMode.minute?.count ?? 0);
  assert.equal(comp.count + st.assessment.special.count + legacyCount, dailyMinuteCount);

  // Verify diverse verdicts exist across byPool / byPhase / calibration for demo coverage
  const allVerdicts = new Set([
    ...Object.values(st.byPool).map((b) => b.verdict),
    ...Object.values(st.byPhase).map((b) => b.verdict),
    ...st.calibration.map((b) => b.verdict),
  ]);
  assert.ok(allVerdicts.has('better'));
  assert.ok(allVerdicts.has('unclear'));
  assert.ok(allVerdicts.has('worse'));
  assert.ok(allVerdicts.has('insufficient'));

  // 4) Non-news judgments are recomputed with the current fill rule.
  const allEntries = await backend.journalList(500);
  const dailySample = allEntries.find((e) => e.mode === 'daily' && e.outcome?.entryRule === 'close');
  assert.ok(dailySample);
  const out = await backend.journalOutcome(dailySample.id);
  assert.equal(out.thresholdPct, 0.5);
  assert.equal(out.scoring, 'v3');
  assert.equal(st.total.unfilled, allEntries.filter((entry) => entry.outcome?.fillable === false).length);
  assert.equal(typeof out.signedRet, 'number');
  assert.equal(typeof out.legacyCorrect, 'boolean');
  const bullish = dailySample.action === 'buy' || dailySample.action === 'hold';
  assert.equal(out.correct, bullish ? out.nextCloseRet > 0.5 : out.nextCloseRet <= 0.5);
  assert.equal(out.legacyCorrect, bullish ? out.nextCloseRet > 0 : out.nextCloseRet <= 0);

  // Seeded data includes (0%, +0.5%] boundary entries where legacyCorrect !== correct
  const divergent = allEntries.filter(
    (e) =>
      e.mode !== 'news' &&
      e.outcome?.available &&
      typeof e.outcome.correct === 'boolean' &&
      typeof e.outcome.legacyCorrect === 'boolean' &&
      e.outcome.correct !== e.outcome.legacyCorrect
  );
  assert.ok(divergent.length > 0, 'mock journal should contain legacyCorrect !== correct examples');

  // 5) Calibration by mode: daily & minute have full trading baselines (no news mixing),
  //    while unfiltered calibration nulls baseline on buckets containing evaluated news
  const dailySt = await backend.journalStats({ mode: 'daily' });
  const dailyEvalBuckets = dailySt.calibration.filter((b) => b.evaluated > 0);
  assert.ok(dailyEvalBuckets.length >= 4);
  assert.ok(dailyEvalBuckets.every((b) => typeof b.baseline === 'number'));

  const minuteSt = await backend.journalStats({ mode: 'minute' });
  const minuteEvalBuckets = minuteSt.calibration.filter((b) => b.evaluated > 0);
  assert.ok(minuteEvalBuckets.length >= 2);
  assert.ok(minuteEvalBuckets.every((b) => typeof b.baseline === 'number'));

  assert.equal(st.byMode.news.baseline, null);
  assert.equal(st.total.baseline, null);

  const [start, end] = (await backend.getMeta()).minuteRange;
  const sealed = await backend.randomQuiz({ mode: 'daily', pool: 'limitup', start, end });
  const { id } = await backend.journalAdd({ mode: 'minute', action: 'buy', code: sealed.code, date: sealed.date,
    stepDate: sealed.date, stepTime: '14:59', confidence: 5, note: '' });
  const blocked = await backend.journalOutcome(id);
  assert.equal(blocked.available, true);
  assert.equal(blocked.fillable, false);
  assert.equal(blocked.entryRule, 'unfilled');
  assert.deepEqual([blocked.correct, blocked.signedRet, blocked.legacyCorrect], [null, null, null]);
  assert.equal(typeof blocked.nextOpenRet, 'number');
  const after = await backend.journalStats({ mode: 'minute' });
  assert.equal(after.total.unfilled, minuteSt.total.unfilled + 1);
  assert.equal(after.total.evaluated, minuteSt.total.evaluated);
  assert.equal(after.total.avgBullRet, minuteSt.total.avgBullRet);
});
