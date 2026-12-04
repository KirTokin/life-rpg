// Тесты ядра Life RPG 2.0: node --test tests/  (часовой пояс задаётся в самом файле)
process.env.TZ = 'Asia/Almaty';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const ctx = vm.createContext({ console, Date, Math, JSON, Intl, crypto: require('crypto').webcrypto });
for (const f of ['config.js', 'core.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
const C = (expr) => vm.runInContext(expr, ctx);
// Массивы из контекста vm — другой realm: сравниваем значения через JSON
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
const core = new Proxy({}, { get: (_, k) => C(k) });

const T0 = new Date('2026-12-01T18:00:00+05:00').getTime();
const H = 3600 * 1000;
let seq = 0;
const act = (ts, payload) => ({ id: `e${String(++seq).padStart(4, '0')}`, type: 'act', ts, payload: { v: 1, ...payload } });

// ----- Книги -----
function bookLog() {
  return [
    act(T0, { k: 'book-add', bookId: 'b1', title: 'Книга', pages: 800, start: 146 }),
    act(T0 + 1, { k: 'read', readId: 'r1', bookId: 'b1', to: 164, mode: 'progress', day: '2026-12-01' }),
  ];
}

test('книга: 146 → 164 = +18, 164 из 800, 20,5%, осталось 636', () => {
  const B = core.computeBooks(bookLog());
  const b = B.books.get('b1');
  assert.equal(b.position, 164);
  assert.equal(b.appPages, 18);
  assert.equal(b.left, 636);
  const s = core.readSummary(B, 'r1');
  assert.equal(s.sub ?? s.main.text, 'Сегодня +18 страниц. Прочитано 164 из 800, 20,5%');
  assert.equal(b.next.pct, 25);
  assert.equal(b.next.page, 200);
  same(b.preStart, []);
});

test('исправление 164 → 160 даёт вклад 14 и пересчитывает итог', () => {
  const log = [...bookLog(), act(T0 + 2, { k: 'read-fix', readId: 'r1', to: 160 })];
  const B = core.computeBooks(log);
  assert.equal(B.books.get('b1').appPages, 14);
  assert.equal(core.readSummary(B, 'r1').sub, 'Сегодня +14 страниц. Прочитано 160 из 800, 20%');
});

test('та же страница не даёт вклада; перечитывание не двигает уникальную часть', () => {
  const log = [...bookLog(),
    act(T0 + 2, { k: 'read', readId: 'r2', bookId: 'b1', to: 164, mode: 'progress', day: '2026-12-01' }),
    act(T0 + 3, { k: 'read', readId: 'r3', bookId: 'b1', to: 160, from: 150, mode: 'reread', day: '2026-12-01' })];
  const B = core.computeBooks(log);
  assert.equal(B.reads.get('r2').unique, 0);
  assert.equal(B.reads.get('r3').unique, 0);
  assert.equal(B.reads.get('r3').reread, 10);
  assert.equal(B.books.get('b1').appPages, 18);
  assert.equal(B.books.get('b1').position, 160);
});

test('параллельные записи одного диапазона не засчитываются дважды', () => {
  const log = [...bookLog(), act(T0 + 1, { k: 'read', readId: 'rB', bookId: 'b1', to: 170, mode: 'progress', day: '2026-12-01' })];
  const B = core.computeBooks(log);
  assert.equal(B.books.get('b1').appPages, 24);
  assert.equal(B.byDay.get('2026-12-01').unique, 24);
});

test('несколько порогов за раз: показан старший, сохранены все; конец книги', () => {
  const log = [act(T0, { k: 'book-add', bookId: 'b2', title: 'Т', pages: 400, start: 0 }),
    act(T0 + 1, { k: 'read', readId: 'x1', bookId: 'b2', to: 210, mode: 'progress', day: '2026-12-01' }),
    act(T0 + 2, { k: 'read', readId: 'x2', bookId: 'b2', to: 400, mode: 'progress', day: '2026-12-02' })];
  const B = core.computeBooks(log);
  const b = B.books.get('b2');
  same(b.milestones.map(m => m.kind === 'first' ? 'first' : m.pct), ['first', 25, 50, 75, 100]);
  assert.match(core.readSummary(B, 'x1').main.text, /половина тома/);
  assert.match(core.readSummary(B, 'x1').others.map(o => o.text).join('|'), /25%.*Первая запись/);
  assert.equal(b.finished, true);
  assert.match(core.readSummary(B, 'x2').main.text, /^Книга прочитана/);
});

test('начальная закладка после порога отмечает стартовое положение, без фиктивной сессии', () => {
  const B = core.computeBooks([act(T0, { k: 'book-add', bookId: 'b3', title: 'Т', pages: 100, start: 30 })]);
  const b = B.books.get('b3');
  same(b.preStart, [25]);
  assert.equal(b.reads.length, 0);
  assert.equal(b.milestones.length, 0);
  assert.equal(B.byDay.size, 0);
});

// ----- Занятия -----
function workout(day, ts, woId, vals, { exId = 'pushup', varId = 'wall', kg } = {}) {
  const evs = [act(ts, { k: 'wo-start', woId, day, src: 'free', items: [{ itemId: `${woId}-i`, exId, varId }] })];
  vals.forEach((r, i) => evs.push(act(ts + (i + 1) * 60000, { k: 'wo-set', woId, setId: `${woId}-s${i}`, itemId: `${woId}-i`, val: kg === undefined ? { reps: r } : { reps: r, kg } })));
  evs.push(act(ts + 10 * 60000, { k: 'wo-finish', woId }));
  return evs;
}

test('8/8/7 → 8/8/8 → 8/8/7 → 8/6: веха, повтор и вклад', () => {
  const log = [
    ...workout('2026-12-01', T0, 'w1', [8, 8, 7]),
    ...workout('2026-12-02', T0 + 24 * H, 'w2', [8, 8, 8]),
    ...workout('2026-12-03', T0 + 48 * H, 'w3', [8, 8, 7]),
    ...workout('2026-12-04', T0 + 72 * H, 'w4', [8, 6]),
  ];
  const T = core.computeTraining(log);
  const s1 = core.workoutSummary(T, 'w1');
  assert.equal(s1.main.text, 'Первое занятие: 23 отжимания в трёх подходах');
  const s2 = core.workoutSummary(T, 'w2');
  assert.equal(s2.main.text, 'Впервые три подхода по восемь');
  assert.match(s2.main.sub, /24 отжимания в трёх подходах, на один больше прошлого занятия/);
  const s3 = core.workoutSummary(T, 'w3');
  assert.equal(s3.main.kind, 'repeat');
  assert.match(s3.main.text, /воспроизведён: 8 \/ 8 \/ 7/);
  const s4 = core.workoutSummary(T, 'w4');
  assert.equal(s4.main.text, 'Сегодня 14 отжиманий в двух подходах');
  assert.match(s4.main.sub, /Вклад в неделю: 84 отжимания за 4 тренировки/);
  const series = [...T.series.values()][0];
  assert.equal(series.bestSet.best, 8);
  assert.equal(series.bestTotal.total, 24);
});

test('другой вес или вариант — отдельный ряд, без «улучшения»', () => {
  const log = [
    ...workout('2026-12-01', T0, 'a', [12], { exId: 'db-curl', varId: 'both', kg: 6 }),
    ...workout('2026-12-02', T0 + 24 * H, 'b', [10], { exId: 'db-curl', varId: 'both', kg: 10 }),
    ...workout('2026-12-03', T0 + 48 * H, 'c', [20], { varId: 'knees' }),
  ];
  const T = core.computeTraining(log);
  assert.equal(T.series.size, 3);
  assert.equal(core.workoutSummary(T, 'b').main.kind, 'first');
});

test('ориентир — медиана последних трёх: 8/8/7 → 8/8/8; вес сам не растёт', () => {
  const log = [
    ...workout('2026-12-01', T0, 'w1', [8, 8, 7]),
    ...workout('2026-12-02', T0 + 24 * H, 'w2', [6, 6, 6]),
    ...workout('2026-12-03', T0 + 48 * H, 'w3', [9, 9, 9]),
  ];
  const T = core.computeTraining(log);
  const o = [...T.series.values()][0].outlook;
  assert.equal(o.kind, 'steady');
  same(o.target, [8, 8, 8]);
  const one = core.computeTraining(workout('2026-12-01', T0, 'x', [5, 5]));
  assert.equal([...one.series.values()][0].outlook.kind, 'little');
});

test('двойное завершение и повтор событий дают один итог', () => {
  const log = workout('2026-12-01', T0, 'w1', [8]);
  log.push(act(T0 + 11 * 60000, { k: 'wo-finish', woId: 'w1' }), act(T0 + 12 * 60000, { k: 'wo-discard', woId: 'w1' }));
  const T = core.computeTraining(log);
  assert.equal(T.done.length, 1);
  assert.equal(T.byDay.get('2026-12-01').length, 1);
  assert.equal(core.activityRewards(T, core.computeBooks(log)).filter(r => r.kind === 'workout').length, 1);
});

test('исправление и удаление подхода пересчитывают итог; убранное упражнение не учитывается', () => {
  const log = workout('2026-12-01', T0, 'w1', [8, 8, 7]);
  log.push(act(T0 + 20 * 60000, { k: 'wo-set-fix', woId: 'w1', setId: 'w1-s2', val: { reps: 8 } }));
  let T = core.computeTraining(log);
  assert.equal([...T.series.values()][0].sessions[0].total, 24);
  log.push(act(T0 + 21 * 60000, { k: 'wo-set-fix', woId: 'w1', setId: 'w1-s0', del: true }));
  T = core.computeTraining(log);
  assert.equal([...T.series.values()][0].sessions[0].total, 16);
  log.push(act(T0 + 22 * 60000, { k: 'wo-item', woId: 'w1', itemId: 'w1-i', op: 'remove' }));
  T = core.computeTraining(log);
  assert.equal(T.series.size, 0);
  assert.equal(T.done.length, 0);
});

test('раздельные стороны сравниваются по меньшей стороне', () => {
  const evs = [act(T0, { k: 'wo-start', woId: 'r', day: '2026-12-01', src: 'free', items: [{ itemId: 'i', exId: 'db-row', varId: 'thigh' }] }),
    act(T0 + 1, { k: 'wo-set', woId: 'r', setId: 's', itemId: 'i', val: { l: 9, r: 10, kg: 6 } }),
    act(T0 + 2, { k: 'wo-finish', woId: 'r' })];
  const T = core.computeTraining(evs);
  same([...T.series.values()][0].sessions[0].sets, [9]);
});

// ----- Старый профиль -----
test('v9: отметки программы → история упражнений; без варианта — без сравнения; одно занятие', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/profile-v9.json'), 'utf8'));
  const T = core.computeTraining(data.log);
  assert.equal(T.legacy.length, 1);
  const keys = [...T.series.keys()].sort();
  same(keys, ['db-row|thigh|load|lr|6', 'pushup|wall|reps|none']);
  same(T.series.get('pushup|wall|reps|none').sessions[0].sets, [10, 9]);
  assert.equal(T.unmatched.filter(x => x.def.exId === 'squat').length, 1);
  // gym + программа = 2 занятия; завершающий квест и его подходы не дают двух
  const total = [...T.byDay.values()].reduce((t, l) => t + l.length, 0);
  assert.equal(total, 2);
});

// ----- Проверка событий -----
test('валидация отклоняет некорректные события', () => {
  const v = core.validActPayload;
  assert.equal(v({ k: 'book-add', bookId: 'b', title: 'Т', pages: 100, start: 101 }), false);
  assert.equal(v({ k: 'read', readId: 'r', bookId: 'b', to: -1, mode: 'progress', day: '2026-12-01' }), false);
  assert.equal(v({ k: 'wo-set', woId: 'w', setId: 's', itemId: 'i', val: { kg: 5 } }), false);
  assert.equal(v({ k: 'wo-set', woId: 'w', setId: 's', itemId: 'i', val: { reps: 8, kg: 6.5 } }), true);
  assert.equal(v({ k: 'unknown' }), false);
});

// ----- Привычки -----
test('поздние игры: окно 22:00–04:00, отсутствие записей ≠ ноль', () => {
  const t = (s) => new Date(s + '+05:00').getTime();
  const log = [
    { id: 'l1', type: 'leisure', category: 'games', start: t('2026-12-01T21:00:00'), end: t('2026-12-01T23:00:00'), ts: 1 },
    { id: 'l2', type: 'leisure', category: 'video', start: t('2026-12-02T20:00:00'), end: t('2026-12-02T20:30:00'), ts: 2 },
  ];
  const h = { cat: 'games', when: 'late', days: 'workdays', metric: 'minutes', target: 60 };
  const st = core.habitStats(h, log, '2026-12-03');
  assert.equal(st.cur.value, 60);
  assert.equal(st.cur.data, 2);
  assert.equal(st.prev.data, 0);
  assert.equal(st.avg, null);
});

// ----- Квесты-цели, дни развития, достижения -----
const noProjects = () => new Map();
function goalsOf(log, projects = noProjects()) {
  const T = core.computeTraining(log);
  const B = core.computeBooks(log);
  const stages = core.stageDoneInfo(log);
  const Q = core.computeQuests(log, T, B, projects, stages);
  const D = core.computeDays(log, T, B, projects, stages);
  return { T, B, Q, D, F: core.computeFeats(T, B, Q, D, projects, stages) };
}

test('цель «до стр. 320»: 318 → 320 выполнено, исправление на 319 снимает выполнение', () => {
  const base = [act(T0, { k: 'book-add', bookId: 'b', title: 'Том', pages: 800, start: 146 }),
    act(T0 + 1, { k: 'quest-add', questId: 'g', type: 'read', name: 'до 320', bookId: 'b', target: 320, startPage: 146 }),
    act(T0 + 2, { k: 'read', readId: 'r1', bookId: 'b', to: 318, mode: 'progress', day: '2026-12-01' }),
    act(T0 + 3, { k: 'read', readId: 'r2', bookId: 'b', to: 320, mode: 'progress', day: '2026-12-01' })];
  let { Q } = goalsOf(base);
  assert.equal(Q.get('g').done, true);
  assert.equal(Q.get('g').source.read, 'r2');
  ({ Q } = goalsOf([...base, act(T0 + 4, { k: 'read-fix', readId: 'r2', to: 319 })]));
  assert.equal(Q.get('g').done, false);
  assert.equal(Q.get('g').progress, '319 / 320, осталось 1');
});

test('цель «3 × 8»: 8/8/7 даёт 2 из 3; одиночные подходы разных дней не складываются; другой вариант отдельно', () => {
  const goal = act(T0, { k: 'quest-add', questId: 'g', type: 'skill', name: '3x8', exId: 'pushup', varId: 'wall', n: 3, m: 8 });
  let { Q } = goalsOf([goal, ...workout('2026-12-01', T0, 'a', [8, 8, 7]),
    ...workout('2026-12-02', T0 + 24 * H, 'b', [8]), ...workout('2026-12-03', T0 + 48 * H, 'c', [8]),
    ...workout('2026-12-04', T0 + 72 * H, 'd', [9, 9, 9], { varId: 'high' })]);
  assert.equal(Q.get('g').done, false);
  assert.match(Q.get('g').progress, /^2 из 3 подходов по восемь/);
  ({ Q } = goalsOf([goal, ...workout('2026-12-01', T0, 'a', [8, 8, 7]), ...workout('2026-12-02', T0 + 24 * H, 'e', [8, 8, 8])]));
  assert.equal(Q.get('g').done, true);
  assert.equal(Q.get('g').source.wo, 'e');
});

test('день развития: чтение и тренировка — один день; план и уход день не засчитывают; старый силовой квест не удваивается', () => {
  const log = [act(T0, { k: 'book-add', bookId: 'b', title: 'Том', pages: 800, start: 146 }),
    act(T0 + 1, { k: 'read', readId: 'r', bookId: 'b', to: 164, mode: 'progress', day: '2026-12-01' }),
    ...workout('2026-12-01', T0 + 2 * H, 'w', [8, 8]),
    { id: 'care', type: 'care', taskId: 'teeth-am', ts: T0 + 24 * H },
    { id: 'pk', type: 'plan', ts: T0 + 24 * H, payload: { op: 'pick-add', pickId: 'p', day: '2026-12-02', ref: { kind: 'workout', slot: 's' }, v: 1 } },
    { id: 'gym', type: 'quest', questId: 'gym', stat: 'strength', xp: 60, gold: 30, ts: T0 + 48 * H, payload: { gameDay: '2026-12-03' } }];
  const { D, B } = goalsOf(log);
  assert.equal(D.get('2026-12-01').dev, true);
  same(core.dayLines(D.get('2026-12-01'), B).map(l => l.text), ['18 страниц «Том»', '1 упражнение, 2 подхода']);
  assert.equal(D.get('2026-12-02')?.dev ?? false, false);
  assert.equal(D.get('2026-12-03').workouts.length, 1);
  assert.equal(D.get('2026-12-03').actions.length, 0);
});

test('достижения: четыре тренировки в календарном месяце, без двойного счёта завершений', () => {
  const log = [];
  for (let i = 0; i < 4; i++) log.push(...workout(`2026-12-0${i + 1}`, T0 + i * 24 * H, `w${i}`, [5]));
  log.push(act(T0 + 5 * H, { k: 'wo-finish', woId: 'w0' }));
  const { F } = goalsOf(log);
  const f = F.find(x => x.id === 'workouts-month-4');
  assert.equal(f.unlocked, true);
  assert.equal(f.day, '2026-12-04');
  assert.equal(F.find(x => x.id === 'first-workout').source.wo, 'w0');
});
