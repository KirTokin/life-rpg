// ===== Life RPG 2.0: ядро вычислений =====
// Чистые функции от журнала: книги и закладки, занятия и подходы, ряды сравнения, вехи, итоги, неделя,
// цели и привычки. Не обращается к DOM и хранилищу — работает в браузере и в тестах (node).
// Новые действия — записи журнала type 'act' с payload.k (вид события). Записи только добавляются:
// исправление — отдельное событие (read-fix, wo-set-fix), побеждает последнее по (ts, id).

// ----- Дата и игровой день (04:00–04:00, неделя с понедельника) -----
function cDateKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function cDayKey(ts) {
  return cDateKey(ts - HEALTH.dayStartHour * 3600 * 1000);
}
function cAddDays(day, n) {
  const d = new Date(day + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return cDateKey(d.getTime());
}
function cWeekday(day) {
  return new Date(day + 'T12:00:00').getDay();
}
function cWeekKey(day) {
  return cAddDays(day, -((cWeekday(day) + 6) % 7));
}
// Начало игрового дня (момент 04:00 этой даты)
function cDayStart(day) {
  const d = new Date(day + 'T12:00:00');
  d.setHours(HEALTH.dayStartHour, 0, 0, 0);
  return d.getTime();
}

// ----- Числа и слова -----
function plural(n, forms) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}
const NUM_M = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять'];
const NUM_F = ['ноль', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять'];
const NUM_GEN = ['', 'одного', 'двух', 'трёх', 'четырёх', 'пяти', 'шести', 'семи', 'восьми', 'девяти', 'десяти'];
const NUM_GEN_F = ['', 'одной', 'двух', 'трёх', 'четырёх', 'пяти', 'шести', 'семи', 'восьми', 'девяти', 'десяти'];
const NUM_PREP = ['', 'одном', 'двух', 'трёх', 'четырёх', 'пяти', 'шести', 'семи', 'восьми', 'девяти', 'десяти'];
const PODHOD = ['подход', 'подхода', 'подходов'];
const PAGE = ['страница', 'страницы', 'страниц'];
const REP = ['повтор', 'повтора', 'повторов'];
const WORKOUT = ['тренировка', 'тренировки', 'тренировок'];

function wordM(n) { return n >= 0 && n <= 10 ? NUM_M[n] : String(n); }
function wordF(n) { return n >= 0 && n <= 10 ? NUM_F[n] : String(n); }
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
// «три подхода», «один подход»
function setsWord(n) { return `${wordM(n)} ${plural(n, PODHOD)}`; }
// «в трёх подходах», «в одном подходе»
function inSets(n) { return n >= 1 && n <= 10 ? `в ${NUM_PREP[n]} ${n === 1 ? 'подходе' : 'подходах'}` : `в ${n} подходах`; }
// «по восемь», «по одному», «по 30 с»
function poWord(m, measure) {
  if (measure === 'time') return `по ${fmtSec(m)}`;
  if (m === 1) return 'по одному';
  return m >= 2 && m <= 10 ? `по ${NUM_M[m]}` : `по ${m}`;
}
function fmtSec(s) {
  if (s < 60) return `${s} с`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} мин ${s % 60} с` : `${m} мин`;
}
function fmtNum(x) { return String(Math.round(x * 10) / 10).replace('.', ','); }
function fmtPct(part, whole) {
  if (!(whole > 0)) return '0%';
  return `${fmtNum(Math.round(part / whole * 1000) / 10)}%`;
}
function fmtDate(day, withWeekday = false) {
  return new Date(day + 'T12:00:00').toLocaleDateString('ru-RU',
    withWeekday ? { weekday: 'short', day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short' });
}

// ----- Проверка событий 'act' -----
const ACT_KINDS = new Set(['book-add', 'book-set', 'book-select', 'read', 'read-fix', 'ex-add', 'tpl-save', 'tpl-remove',
  'wo-start', 'wo-item', 'wo-set', 'wo-set-fix', 'wo-finish', 'wo-discard', 'goal-set', 'habit-set', 'quest-add', 'quest-set']);
const QUEST_STATUSES = ['active', 'paused', 'archived'];
const isId = v => typeof v === 'string' && v.length > 0 && v.length <= 64;
const isDay = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isText = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max && (min === 0 || v.trim().length >= min);
const opt = (v, f) => v === undefined || f(v);
const BOOK_MAX_PAGES = 100000;

function validSetVal(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const keys = Object.keys(v);
  if (!keys.length || keys.some(k => !['reps', 'sec', 'kg', 'l', 'r'].includes(k))) return false;
  const main = v.reps !== undefined || v.sec !== undefined || (v.l !== undefined && v.r !== undefined);
  return main && opt(v.reps, x => isInt(x, 0, 999)) && opt(v.sec, x => isInt(x, 0, 86400))
    && opt(v.l, x => isInt(x, 0, 86400)) && opt(v.r, x => isInt(x, 0, 86400))
    && opt(v.kg, x => Number.isFinite(x) && x >= 0 && x <= 500);
}

function validTarget(t) {
  return Array.isArray(t) && t.length <= 20 && t.every(x => isInt(x, 0, 86400));
}

function validWoItem(i) {
  return i && typeof i === 'object' && isId(i.itemId) && isId(i.exId) && isId(i.varId)
    && opt(i.sets, x => isInt(x, 1, 20)) && opt(i.target, validTarget);
}

function validActPayload(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p) || !ACT_KINDS.has(p.k)) return false;
  switch (p.k) {
    case 'book-add':
      return isId(p.bookId) && isText(p.title, 200, 1) && isInt(p.pages, 1, BOOK_MAX_PAGES) && isInt(p.start, 0, p.pages)
        && opt(p.series, x => isText(x, 200)) && opt(p.volume, x => isText(x, 20));
    case 'book-set':
      return isId(p.bookId) && (
        (p.field === 'title' && isText(p.value, 200, 1))
        || (p.field === 'pages' && isInt(p.value, 1, BOOK_MAX_PAGES))
        || (p.field === 'series' && isText(p.value, 200))
        || (p.field === 'volume' && isText(p.value, 20))
        || (p.field === 'archived' && typeof p.value === 'boolean'));
    case 'book-select': return isId(p.bookId);
    case 'read':
      return isId(p.readId) && isId(p.bookId) && isInt(p.to, 0, BOOK_MAX_PAGES) && isDay(p.day)
        && (p.mode === 'progress' || p.mode === 'reread')
        && (p.mode !== 'reread' || (isInt(p.from, 0, BOOK_MAX_PAGES) && p.from <= p.to))
        && opt(p.note, x => isText(x, 2000));
    case 'read-fix':
      return isId(p.readId) && (p.del === true || (isInt(p.to, 0, BOOK_MAX_PAGES) && opt(p.from, x => isInt(x, 0, p.to))));
    case 'ex-add':
      return isId(p.exId) && isText(p.name, 80, 1) && Boolean(MEASURES[p.measure]) && SIDES.includes(p.sides);
    case 'tpl-save':
      return isId(p.tplId) && isText(p.name, 80, 1) && Array.isArray(p.items) && p.items.length >= 1 && p.items.length <= 50
        && p.items.every(i => i && isId(i.exId) && isId(i.varId) && opt(i.sets, x => isInt(x, 1, 20)));
    case 'tpl-remove': return isId(p.tplId);
    case 'wo-start':
      return isId(p.woId) && isDay(p.day) && ['free', 'repeat', 'program', 'template'].includes(p.src)
        && opt(p.ref, isId) && opt(p.pickId, isId) && Array.isArray(p.items) && p.items.length <= 50 && p.items.every(validWoItem);
    case 'wo-item':
      return isId(p.woId) && isId(p.itemId) && (
        (p.op === 'add' && isId(p.exId) && isId(p.varId) && opt(p.pos, Number.isFinite) && opt(p.sets, x => isInt(x, 1, 20)))
        || (['remove', 'skip', 'unskip'].includes(p.op))
        || (p.op === 'move' && Number.isFinite(p.pos))
        || (p.op === 'variant' && isId(p.varId))
        || (p.op === 'target' && validTarget(p.target)));
    case 'wo-set': return isId(p.woId) && isId(p.setId) && isId(p.itemId) && validSetVal(p.val);
    case 'wo-set-fix': return isId(p.woId) && isId(p.setId) && (p.del === true || validSetVal(p.val));
    case 'wo-finish': return isId(p.woId) && opt(p.auto, x => typeof x === 'boolean');
    case 'wo-discard': return isId(p.woId) && opt(p.auto, x => typeof x === 'boolean');
    case 'goal-set': return GOALS.some(g => g.id === p.goalId) && isInt(p.value, 0, 10000);
    case 'quest-add':
      if (!(isId(p.questId) && QUEST_TYPES[p.type] && isText(p.name, 120, 1) && opt(p.note, x => isText(x, 300)))) return false;
      if (p.type === 'read') return isId(p.bookId) && opt(p.target, x => isInt(x, 1, BOOK_MAX_PAGES)) && isInt(p.startPage, 0, BOOK_MAX_PAGES);
      if (p.type === 'skill') return isId(p.exId) && isId(p.varId) && isInt(p.n, 1, 20) && isInt(p.m, 1, 86400) && opt(p.kg, x => Number.isFinite(x) && x >= 0 && x <= 500);
      return isId(p.projectId);
    case 'quest-set':
      return isId(p.questId) && (
        (p.field === 'name' && isText(p.value, 120, 1))
        || (p.field === 'note' && isText(p.value, 300))
        || (p.field === 'status' && QUEST_STATUSES.includes(p.value))
        || (p.field === 'target' && (p.value === null || isInt(p.value, 1, BOOK_MAX_PAGES)))
        || ((p.field === 'n') && isInt(p.value, 1, 20))
        || ((p.field === 'm') && isInt(p.value, 1, 86400)));
    case 'habit-set':
      return isId(p.habitId) && (p.off === true || (
        ['any', ...LEISURE.categories.map(c => c.id)].includes(p.cat) && Boolean(HABIT_OPTIONS.when[p.when])
        && Boolean(HABIT_OPTIONS.days[p.days]) && Boolean(HABIT_OPTIONS.metric[p.metric]) && isInt(p.target, 0, 100000)));
    default: return false;
  }
}

function actOrder(a, b) {
  return (a.ts - b.ts) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

// Действующие события 'act' по порядку (ts, id)
function actEvents(log, prefix) {
  return log.filter(e => !e.deleted && e.type === 'act' && e.payload && (!prefix || e.payload.k.startsWith(prefix)))
    .sort(actOrder);
}

// ----- Каталог упражнений: встроенный + свои -----
function buildCatalog(log) {
  const map = new Map(EXERCISES.map(ex => [ex.id, { ...ex, custom: false }]));
  for (const e of actEvents(log, 'ex-add')) {
    const p = e.payload;
    if (map.has(p.exId)) continue;
    map.set(p.exId, { id: p.exId, name: p.name, noun: REP, custom: true, created: e.ts,
      eachLabel: 'каждой стороной', variants: [{ id: 'std', name: 'Обычный', measure: p.measure, sides: p.sides }] });
  }
  return map;
}

// Упражнение и вариант → единица, стороны, подписи. Неизвестные — без сравнения.
function resolveDef(catalog, exId, varId) {
  const ex = catalog.get(exId);
  const v = ex?.variants.find(x => x.id === varId);
  if (!ex || !v) {
    return { exId, varId, name: ex?.name ?? exId, varName: varId, measure: 'reps', sides: 'none', noun: REP, unknown: true };
  }
  return { exId, varId, name: ex.name, varName: v.name, measure: v.measure, sides: v.sides ?? 'none',
    noun: v.measure === 'time' ? null : (ex.noun ?? REP), eachLabel: ex.eachLabel ?? 'каждой стороной', custom: ex.custom };
}

function unitLabel(def) {
  const m = MEASURES[def.measure];
  const parts = [def.measure === 'load' ? 'кг одной гантели × повторы' : m.name];
  if (def.sides === 'each') parts.push(def.eachLabel);
  if (def.sides === 'lr') parts.push('левая и правая отдельно');
  return parts.join(', ');
}

// Число подхода для сравнения: повторы или секунды; у раздельных сторон — меньшая сторона
function setScalar(val, def) {
  if (!val) return null;
  if (def.sides === 'lr') return Number.isInteger(val.l) && Number.isInteger(val.r) ? Math.min(val.l, val.r) : null;
  const v = def.measure === 'time' ? val.sec : val.reps;
  return Number.isInteger(v) ? v : null;
}

function fmtSetVal(val, def, withKg = true) {
  if (!val) return '—';
  const unit = def.measure === 'time' ? (x => fmtSec(x)) : (x => String(x));
  let s = def.sides === 'lr' ? `Л ${unit(val.l)} · П ${unit(val.r)}` : unit(def.measure === 'time' ? val.sec : val.reps);
  if (withKg && def.measure === 'load' && val.kg !== undefined) s += ` × ${fmtNum(val.kg)} кг`;
  return s;
}

function patternText(sets, measure) {
  return sets.map(x => (measure === 'time' ? fmtSec(x) : String(x))).join(' / ');
}

function amountText(total, def) {
  if (def.measure === 'time') return fmtSec(total);
  return `${total} ${plural(total, def.noun ?? REP)}`;
}

// ===== Книги и чтение =====
// Закладка — страница, на которой остановился. Вклад приложения — страницы сверх максимума, достигнутого
// раньше (по порядку записей): одинаковый диапазон не засчитывается дважды, в том числе с двух устройств.
// Перечитывание — отдельная практика: не двигает уникально пройденную часть книги.
function computeBooks(log) {
  const evs = actEvents(log).filter(e => ['book-add', 'book-set', 'book-select', 'read', 'read-fix'].includes(e.payload.k));
  const books = new Map();
  const reads = new Map();
  const fixes = new Map();
  let selected = null;
  for (const e of evs) {
    const p = e.payload;
    if (p.k === 'book-add' && !books.has(p.bookId)) {
      books.set(p.bookId, { id: p.bookId, title: p.title, pagesSet: p.pages, start: p.start, series: p.series ?? '',
        volume: p.volume ?? '', archived: false, created: e.ts, addId: e.id, reads: [], milestones: [] });
    }
  }
  for (const e of evs) {
    const p = e.payload;
    const b = books.get(p.bookId);
    if (p.k === 'book-set' && b) {
      if (p.field === 'pages') b.pagesSet = p.value;
      else b[p.field] = p.value;
    } else if (p.k === 'book-select' && b) {
      selected = p.bookId;
    } else if (p.k === 'read' && b && !reads.has(p.readId)) {
      reads.set(p.readId, { id: p.readId, entryId: e.id, bookId: p.bookId, ts: e.ts, day: p.day, mode: p.mode,
        to: p.to, from: p.from, note: p.note ?? '', orig: { to: p.to, from: p.from }, fixed: false, del: false });
    } else if (p.k === 'read-fix') {
      if (!fixes.has(p.readId)) fixes.set(p.readId, []);
      fixes.get(p.readId).push(e);
    }
  }
  for (const [readId, list] of fixes) {
    const r = reads.get(readId);
    if (!r) continue;
    for (const e of list) {
      const p = e.payload;
      r.fixed = true;
      r.fixTs = e.ts;
      if (p.del) { r.del = true; continue; }
      r.del = false;
      r.to = p.to;
      if (p.from !== undefined) r.from = p.from;
    }
  }
  const byDay = new Map();
  const dayRec = d => {
    if (!byDay.has(d)) byDay.set(d, { day: d, unique: 0, reread: 0, reads: [] });
    return byDay.get(d);
  };
  for (const r of reads.values()) books.get(r.bookId).reads.push(r);
  for (const b of books.values()) {
    b.reads.sort((x, y) => (x.ts - y.ts) || (x.entryId < y.entryId ? -1 : 1));
    const live = b.reads.filter(r => !r.del);
    const reached = Math.max(b.start, ...live.map(r => r.to));
    b.pages = Math.max(b.pagesSet, reached);
    const ths = GROWTH_RULES.bookMilestones.map(pct => ({ pct, page: pct >= 100 ? b.pages : Math.ceil(b.pages * pct / 100) }));
    b.preStart = ths.filter(t => t.page <= b.start && b.start > 0).map(t => t.pct);
    let pos = b.start;
    let max = b.start;
    let first = true;
    for (const r of live) {
      const startFrom = r.mode === 'reread' ? Math.min(r.from ?? r.to, r.to) : pos;
      r.before = { pos, max };
      r.unique = Math.max(0, r.to - max);
      r.reread = Math.max(0, Math.min(r.to, max) - startFrom);
      r.pages = r.unique + r.reread;
      r.crossed = ths.filter(t => t.page > max && t.page <= r.to).map(t => ({ kind: 'pct', pct: t.pct, page: t.page }));
      if (first) {
        r.first = true;
        first = false;
        b.milestones.push({ kind: 'first', readId: r.id, ts: r.ts, day: r.day });
      }
      for (const c of r.crossed) b.milestones.push({ ...c, readId: r.id, ts: r.ts, day: r.day });
      pos = r.to;
      max = Math.max(max, r.to);
      r.after = { pos, max };
      const d = dayRec(r.day);
      d.unique += r.unique;
      d.reread += r.reread;
      d.reads.push(r);
    }
    b.position = pos;
    b.maxPos = max;
    b.appPages = max - b.start;
    b.left = b.pages - pos;
    b.finished = max >= b.pages;
    b.finishedRead = b.finished ? live.find(r => r.crossed?.some(c => c.pct === 100)) ?? null : null;
    b.next = ths.find(t => t.page > max) ?? null;
    b.lastTs = Math.max(b.created, ...live.map(r => r.ts));
    b.notes = live.filter(r => r.note);
  }
  const list = [...books.values()];
  const active = list.filter(b => !b.archived);
  if (!books.has(selected) || books.get(selected).archived) {
    const reading = active.filter(b => !b.finished).sort((a, b) => b.lastTs - a.lastTs);
    selected = reading[0]?.id ?? null;
  }
  return { books, reads, list, selected, byDay };
}

// Итог записи чтения: главная строка и подробности. Порядок: веха → личное улучшение → вклад.
function readSummary(B, readId) {
  const r = B.reads.get(readId);
  if (!r) return null;
  const b = B.books.get(r.bookId);
  if (r.del) return { book: b, read: r, deleted: true, main: { kind: 'deleted', text: 'Запись чтения отменена' }, others: [], lines: [] };
  const dayReads = b.reads.filter(x => !x.del && x.day === r.day);
  const dayUnique = dayReads.reduce((t, x) => t + x.unique, 0);
  const pct = fmtPct(b.position, b.pages);
  const events = [];
  const top = [...(r.crossed ?? [])].sort((x, y) => y.pct - x.pct)[0];
  if (top?.pct === 100) events.push({ kind: 'milestone', text: `Книга прочитана: «${b.title}» — ${b.pages} из ${b.pages}` });
  else if (top) events.push({ kind: 'milestone', text: `Веха: ${top.pct === 50 ? 'половина' : top.pct === 25 ? 'четверть' : 'три четверти'} тома — страница ${top.page}` });
  for (const c of (r.crossed ?? []).filter(c => c !== top)) events.push({ kind: 'milestone', text: `Также пройдено ${c.pct}% (с. ${c.page})` });
  if (r.first) events.push({ kind: 'milestone', text: `Первая запись в книге «${b.title}»` });
  // Личное улучшение: больше всего уникальных страниц за игровой день (по всем книгам)
  const prevBest = Math.max(0, ...[...B.byDay.values()].filter(d => d.day < r.day).map(d => d.unique));
  const today = B.byDay.get(r.day)?.unique ?? 0;
  const hadBefore = [...B.byDay.keys()].some(d => d < r.day);
  if (hadBefore && today > prevBest && r.unique > 0) events.push({ kind: 'improve', text: `Лучший день чтения: ${today} ${plural(today, PAGE)} (было ${prevBest})` });
  let contribution;
  if (r.mode === 'reread') {
    contribution = `Перечитано ${r.reread} ${plural(r.reread, PAGE)} (с. ${r.from}–${r.to})${r.unique ? `, новых: ${r.unique}` : ''}. Пройденная часть книги не изменилась${r.unique ? ' кроме новых страниц' : ''}`;
  } else if (r.unique > 0) {
    contribution = `Сегодня +${dayUnique} ${plural(dayUnique, PAGE)}${dayReads.length > 1 ? ` (эта запись: +${r.unique})` : ''}. Прочитано ${b.position} из ${b.pages}, ${pct}`;
  } else {
    contribution = `Закладка: с. ${b.position} из ${b.pages}, ${pct}. Новых страниц нет`;
  }
  // Дельта страниц — в главной строке или под ней (на каждом чтении, даже между вехами)
  const lines = [];
  lines.push(`Вклад приложения в книгу: ${b.appPages} ${plural(b.appPages, PAGE)} · осталось ${b.left}`);
  if (b.next && !b.finished) lines.push(`До ${b.next.pct === 100 ? 'конца тома' : `${b.next.pct}%`} (с. ${b.next.page}): ${b.next.page - b.maxPos} ${plural(b.next.page - b.maxPos, PAGE)}`);
  const main = events[0] ?? { kind: 'contribution', text: contribution };
  return { book: b, read: r, main, sub: events.length ? contribution : null, others: events.slice(1), lines };
}

// ===== Занятия =====
// Состояние занятия — свёртка событий wo-* по (ts, id). Подходы принадлежат игровому дню начала.
// Итог ровно один: побеждает самое раннее завершение (wo-finish) или закрытие без записи (wo-discard).
function computeWorkouts(log, catalog) {
  const evs = actEvents(log, 'wo-');
  const map = new Map();
  for (const e of evs) {
    const p = e.payload;
    if (p.k !== 'wo-start' || map.has(p.woId)) continue;
    const items = new Map();
    p.items.forEach((it, i) => items.set(it.itemId, { id: it.itemId, exId: it.exId, varId: it.varId, pos: i + 1,
      sets: it.sets ?? null, target: it.target ?? null, removed: false, skipped: false, addedTs: e.ts }));
    map.set(p.woId, { id: p.woId, day: p.day, startTs: e.ts, src: p.src, ref: p.ref ?? null, pickId: p.pickId ?? null,
      items, setMap: new Map(), finishEv: null, discardEv: null, lastTs: e.ts });
  }
  for (const e of evs) {
    const p = e.payload;
    const w = map.get(p.woId);
    if (!w || p.k === 'wo-start') continue;
    w.lastTs = Math.max(w.lastTs, e.ts);
    if (p.k === 'wo-item') {
      const it = w.items.get(p.itemId);
      if (p.op === 'add') {
        if (!it) {
          const pos = p.pos ?? Math.max(0, ...[...w.items.values()].map(x => x.pos)) + 1;
          w.items.set(p.itemId, { id: p.itemId, exId: p.exId, varId: p.varId, pos, sets: p.sets ?? null, target: null,
            removed: false, skipped: false, addedTs: e.ts });
        }
      } else if (it) {
        if (p.op === 'remove') it.removed = true;
        else if (p.op === 'skip') it.skipped = true;
        else if (p.op === 'unskip') it.skipped = false;
        else if (p.op === 'move') it.pos = p.pos;
        else if (p.op === 'target') it.target = p.target;
        else if (p.op === 'variant' && ![...w.setMap.values()].some(s => s.itemId === it.id)) it.varId = p.varId;
      }
    } else if (p.k === 'wo-set') {
      if (!w.setMap.has(p.setId) && w.items.has(p.itemId)) {
        w.setMap.set(p.setId, { id: p.setId, entryId: e.id, itemId: p.itemId, ts: e.ts, val: p.val, orig: p.val, del: false, fixed: false });
      }
    } else if (p.k === 'wo-set-fix') {
      const s = w.setMap.get(p.setId);
      if (s) {
        s.fixed = true;
        if (p.del) s.del = true;
        else { s.del = false; s.val = p.val; }
      }
    } else if (p.k === 'wo-finish') {
      if (!w.finishEv && !w.discardEv) w.finishEv = e;
    } else if (p.k === 'wo-discard') {
      if (!w.finishEv && !w.discardEv) w.discardEv = e;
    }
  }
  const list = [];
  for (const w of map.values()) {
    w.itemList = [...w.items.values()].sort((a, b) => (a.pos - b.pos) || (a.addedTs - b.addedTs) || (a.id < b.id ? -1 : 1));
    for (const it of w.itemList) {
      it.def = resolveDef(catalog, it.exId, it.varId);
      it.setList = [...w.setMap.values()].filter(s => s.itemId === it.id)
        .sort((a, b) => (a.ts - b.ts) || (a.entryId < b.entryId ? -1 : 1));
      it.active = it.removed ? [] : it.setList.filter(s => !s.del);
    }
    w.setCount = w.itemList.reduce((t, it) => t + it.active.length, 0);
    w.finishTs = w.finishEv?.ts ?? null;
    w.auto = Boolean(w.finishEv?.payload.auto || w.discardEv?.payload.auto);
    w.status = w.finishEv ? (w.setCount ? 'done' : 'empty') : w.discardEv ? 'discarded' : 'open';
    w.lastSetTs = Math.max(0, ...w.itemList.flatMap(it => it.active.map(s => s.ts)));
    list.push(w);
  }
  list.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || ((a.finishTs ?? a.startTs) - (b.finishTs ?? b.startTs)) || (a.id < b.id ? -1 : 1));
  return { map, list, done: list.filter(w => w.status === 'done'), open: list.filter(w => w.status === 'open') };
}

// Занятия старой программы с отметками подходов → записи истории 2.0 (только завершённые результатом)
function legacyWorkouts(log, catalog) {
  const plan = log.filter(e => !e.deleted && e.type === 'plan' && e.payload).sort(actOrder);
  const sessions = new Map();
  for (const e of plan) {
    const p = e.payload;
    if (p.op === 'session-start' && !sessions.has(p.sessionId)) sessions.set(p.sessionId, { id: p.sessionId, day: p.day, prog: p.prog, marks: new Map() });
  }
  for (const e of plan) {
    const p = e.payload;
    const s = sessions.get(p.sessionId);
    if (p.op === 'session-mark' && s && cDayKey(e.ts) === s.day) s.marks.set(p.itemId, p);
  }
  const results = new Map();
  for (const e of log) {
    if (e.deleted || (e.type ?? 'quest') !== 'quest' || !e.payload?.prog || !e.payload.sessionId) continue;
    const prev = results.get(e.payload.sessionId);
    if (!prev || actOrder(e, prev) < 0) results.set(e.payload.sessionId, e);
  }
  const out = [];
  for (const [sid, res] of results) {
    const s = sessions.get(sid);
    const m = s && LEGACY_PROGRAM_MAP[s.prog?.id];
    if (!m) continue;
    const done = new Set(res.payload.prog.items ?? [...s.marks].filter(([, x]) => x.done).map(([id]) => id));
    const items = [];
    for (const [key, conf] of Object.entries(m)) {
      const vName = s.marks.get(`ex:${key}`)?.variant;
      const varId = vName ? conf.variants[vName] ?? null : (Object.keys(conf.variants).length ? null : conf.defaultVar);
      const def = varId ? resolveDef(catalog, conf.exId, varId) : { ...resolveDef(catalog, conf.exId, '?'), unknown: true };
      const sets = [];
      let ambiguous = !varId;
      for (let k = 1; k <= 20; k++) {
        const id = `${key}-${k}`;
        if (!done.has(id)) continue;
        const mk = s.marks.get(id) ?? {};
        let val = null;
        if (conf.sides && Number.isInteger(mk.reps) && Number.isInteger(mk.reps2)) {
          val = { [conf.sides[0]]: mk.reps, [conf.sides[1]]: mk.reps2 };
        } else if (conf.pairEqual && Number.isInteger(mk.reps) && (mk.reps2 === undefined || mk.reps2 === mk.reps)) {
          val = { reps: mk.reps };
        } else if (!conf.sides && !conf.pairEqual && Number.isInteger(mk.reps)) {
          val = { reps: mk.reps };
        }
        if (val && mk.kg !== undefined) val.kg = mk.kg;
        if (!val) ambiguous = true;
        else if (def.measure === 'load' && val.kg === undefined) ambiguous = true;
        else if (def.measure !== 'load' && val.kg > 0) ambiguous = true;
        sets.push({ id: `${sid}:${id}`, ts: res.ts, val });
      }
      if (sets.length) items.push({ id: `${sid}:${key}`, exId: conf.exId, varId: varId ?? '?', def, active: sets, ambiguous });
    }
    out.push({ id: `legacy:${sid}`, legacy: true, sessionId: sid, resultId: res.id, day: s.day, startTs: res.ts, finishTs: res.ts,
      status: 'done', itemList: items, setCount: items.reduce((t, it) => t + it.active.length, 0) });
  }
  return out;
}

// Ряды сравнения: одно упражнение, вариант, единица, способ учёта сторон и (для веса) килограммы.
// Подходы занятия с другим весом образуют отдельный ряд.
function seriesKey(def, kg) {
  return `${def.exId}|${def.varId}|${def.measure}|${def.sides}${def.measure === 'load' ? `|${kg ?? '?'}` : ''}`;
}

function buildSeries(workouts) {
  const series = new Map();
  const unmatched = [];
  for (const w of workouts) {
    for (const it of w.itemList) {
      if (!it.active.length) continue;
      const def = it.def;
      const groups = new Map();
      for (const s of it.active) {
        const kg = def.measure === 'load' ? s.val?.kg : undefined;
        const k = seriesKey(def, kg);
        if (!groups.has(k)) groups.set(k, { kg, sets: [] });
        groups.get(k).sets.push(s);
      }
      for (const [key, g] of groups) {
        const values = g.sets.map(s => setScalar(s.val, def));
        const comparable = !def.unknown && !it.ambiguous && values.every(v => v !== null) && !(def.measure === 'load' && g.kg === undefined);
        const rec = { key, woId: w.id, itemId: it.id, legacy: Boolean(w.legacy), day: w.day, ts: w.finishTs ?? w.startTs,
          def, kg: g.kg, vals: g.sets.map(s => s.val), sets: values, n: values.length,
          total: values.reduce((t, v) => t + (v ?? 0), 0), best: Math.max(...values.map(v => v ?? 0)), comparable };
        if (!comparable) { unmatched.push(rec); continue; }
        if (!series.has(key)) series.set(key, { key, def, kg: g.kg, sessions: [] });
        series.get(key).sessions.push(rec);
      }
    }
  }
  for (const s of series.values()) {
    s.sessions.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || (a.ts - b.ts) || (a.woId < b.woId ? -1 : 1));
    analyzeSeries(s);
  }
  return { series, unmatched };
}

function samePattern(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

// События каждого занятия ряда относительно предыдущих: исходная точка, веха N×M, рекорды, повтор
function analyzeSeries(s) {
  const step = MEASURES[s.def.measure].step;
  let bestSet = -Infinity;
  let bestTotal = -Infinity;
  let bestTotalN = 0;
  s.milestones = [];
  s.sessions.forEach((x, i) => {
    const prevs = s.sessions.slice(0, i);
    const prev = prevs[prevs.length - 1] ?? null;
    const ev = { prev, first: i === 0, milestone: null, prBest: null, prTotal: null, repeat: null };
    const M = Math.min(...x.sets);
    if (i === 0) ev.milestone = { kind: 'first' };
    else if (M > 0 && !prevs.some(p => p.sets.filter(v => v >= M).length >= x.n)) ev.milestone = { kind: 'nxm', n: x.n, m: M };
    if (i > 0 && x.best > bestSet) ev.prBest = { value: x.best, was: bestSet };
    if (i > 0 && x.total > bestTotal) ev.prTotal = { value: x.total, n: x.n, was: bestTotal, wasN: bestTotalN };
    if (i > 0) {
      const same = [...prevs].reverse().find(p => samePattern(p.sets, x.sets));
      if (same) ev.repeat = { day: same.day, woId: same.woId };
    }
    x.ev = ev;
    if (ev.milestone) s.milestones.push({ ...ev.milestone, day: x.day, woId: x.woId, ts: x.ts, sets: x.sets });
    bestSet = Math.max(bestSet, x.best);
    if (x.total > bestTotal) { bestTotal = x.total; bestTotalN = x.n; }
  });
  s.bestSet = s.sessions.length ? s.sessions.reduce((a, b) => (b.best > a.best ? b : a)) : null;
  s.bestTotal = s.sessions.length ? s.sessions.reduce((a, b) => (b.total > a.total ? b : a)) : null;
  s.outlook = seriesOutlook(s.sessions, step);
}

// Ориентир и ближайшая веха ряда. Ориентир — по желанию; вес автоматически не повышается.
function seriesOutlook(list, step, window = GROWTH_RULES.targetWindow) {
  if (!list.length) return { kind: 'new' };
  const last = list[list.length - 1];
  const next = (n, sessions) => {
    let mMax = 0;
    for (const x of sessions) {
      if (x.n < n) continue;
      const desc = [...x.sets].sort((a, b) => b - a);
      mMax = Math.max(mMax, desc[n - 1]);
    }
    const m = step > 1 ? Math.ceil((mMax + 1) / step) * step : mMax + step;
    return { n, m };
  };
  if (list.length === 1) return { kind: 'little', prev: last, target: [...last.sets], next: next(last.n, list) };
  const recent = list.slice(-window);
  const byTotal = [...recent].sort((a, b) => (a.total - b.total) || (a.ts - b.ts));
  const base = byTotal[recent.length % 2 ? (recent.length - 1) / 2 : recent.length / 2 - 1];
  const target = [...base.sets];
  const max = Math.max(...target);
  const min = Math.min(...target);
  if (max === min) target[0] += step;
  else {
    const idx = target.lastIndexOf(min);
    target[idx] = Math.min(min + step, max);
  }
  return { kind: 'steady', prev: last, base, target, next: next(base.n, list), window: recent.length };
}

function milestoneText(ms, def, kg) {
  const kgText = def.measure === 'load' && kg !== undefined ? ` с ${fmtNum(kg)} кг` : '';
  const side = def.sides === 'each' ? ` ${def.eachLabel}` : def.sides === 'lr' ? ' каждой стороной' : '';
  if (ms.kind === 'first') return 'Исходная точка';
  return `${setsWord(ms.n)} ${poWord(ms.m, def.measure)}${side}${kgText}`;
}

// ===== Все занятия: свёртка, история старой программы, ряды =====
function computeTraining(log) {
  const catalog = buildCatalog(log);
  const W = computeWorkouts(log, catalog);
  const legacy = legacyWorkouts(log, catalog);
  const S = buildSeries([...legacy, ...W.done].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0) || ((a.finishTs ?? 0) - (b.finishTs ?? 0))));
  // Шаблоны пользователя: последняя версия по tplId
  const templates = new Map();
  for (const e of actEvents(log, 'tpl-')) {
    const p = e.payload;
    if (p.k === 'tpl-save') templates.set(p.tplId, { id: p.tplId, name: p.name, items: p.items, ts: e.ts });
    else templates.delete(p.tplId);
  }
  // Занятия по дням: новые завершённые и старые выполнения силовых квестов (одно выполнение — одно занятие)
  const byDay = new Map();
  const add = (day, rec) => {
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push(rec);
  };
  for (const w of W.done) add(w.day, { kind: 'workout', id: w.id, ts: w.finishTs });
  for (const e of log) {
    if (e.deleted || (e.type ?? 'quest') !== 'quest' || !['gym', 'home-str'].includes(e.questId)) continue;
    add(e.payload?.gameDay ?? cDayKey(e.ts), { kind: 'quest', id: e.id, ts: e.ts, questId: e.questId, prog: Boolean(e.payload?.prog) });
  }
  return { catalog, ...W, legacy, series: S.series, unmatched: S.unmatched, templates, byDay };
}

// Ряды, к которым относится пункт занятия (по выбранному варианту и, для веса, по последнему весу)
function itemSeries(T, def, kg) {
  return T.series.get(seriesKey(def, kg)) ?? null;
}

// Последний вес ряда упражнения-варианта (для подсказки)
function lastKg(T, def) {
  let best = null;
  for (const s of T.series.values()) {
    if (s.def.exId !== def.exId || s.def.varId !== def.varId || s.def.measure !== 'load') continue;
    const last = s.sessions[s.sessions.length - 1];
    if (!best || last.ts > best.ts) best = last;
  }
  return best?.kg;
}

// Итог занятия. Главная строка: веха → личное улучшение → подтверждённый повтор → вклад.
function workoutSummary(T, woId, ctx = {}) {
  const w = T.map.get(woId) ?? T.legacy.find(x => x.id === woId);
  if (!w) return null;
  const rank = { nxm: 1, first: 2, pr: 3, repeat: 4, contribution: 5 };
  const dayWord = ctx.today && ctx.today !== w.day ? 'За занятие' : 'Сегодня';
  const events = [];
  const exercises = [];
  for (const it of w.itemList) {
    if (!it.active?.length) continue;
    const recs = [...T.series.values()].flatMap(s => s.sessions.filter(x => x.woId === w.id && x.itemId === it.id).map(x => ({ s, x })));
    const unmatched = T.unmatched.filter(x => x.woId === w.id && x.itemId === it.id);
    for (const { s, x } of recs) {
      const def = s.def;
      const ev = x.ev;
      const amount = `${amountText(x.total, def)} ${inSets(x.n)}`;
      let vsPrev = '';
      if (ev.prev) {
        const d = x.total - ev.prev.total;
        const sameN = ev.prev.n === x.n;
        const unit = def.measure === 'time' ? fmtSec(Math.abs(d)) : `${Math.abs(d) <= 10 ? wordM(Math.abs(d)) : Math.abs(d)}`;
        vsPrev = d === 0 ? 'столько же, сколько в прошлом занятии'
          : `на ${unit} ${d > 0 ? 'больше' : 'меньше'} прошлого занятия`;
        if (!sameN) vsPrev += ` (тогда ${amountText(ev.prev.total, def)} ${inSets(ev.prev.n)})`;
      }
      const kgText = def.measure === 'load' && x.kg !== undefined ? ` · ${fmtNum(x.kg)} кг` : '';
      const line = { name: def.name, varName: def.varName, unit: unitLabel(def), pattern: patternText(x.sets, def.measure) + kgText,
        total: amount, prev: ev.prev ? { pattern: patternText(ev.prev.sets, def.measure), day: ev.prev.day, woId: ev.prev.woId } : null,
        best: s.bestSet ? { value: s.bestSet.best, day: s.bestSet.day } : null, key: s.key, comparable: true, events: [] };
      const amountCap = cap(amount);
      if (ev.milestone?.kind === 'first') {
        line.events.push({ kind: 'first', text: `Первое занятие: ${amount}`, sub: `${def.name} (${def.varName}) — исходная точка ряда${kgText}` });
      }
      if (ev.milestone?.kind === 'nxm') {
        line.events.push({ kind: 'nxm', text: `Впервые ${setsWord(ev.milestone.n)} ${poWord(ev.milestone.m, def.measure)}`, sub: `${def.name}${kgText}: ${amountCap}${vsPrev ? `, ${vsPrev}` : ''}` });
      }
      if (ev.prBest && !ev.milestone) {
        line.events.push({ kind: 'pr', text: `Личный рекорд подхода: ${def.measure === 'time' ? fmtSec(ev.prBest.value) : ev.prBest.value} (было ${def.measure === 'time' ? fmtSec(ev.prBest.was) : ev.prBest.was})`, sub: `${def.name}${kgText}: ${amountCap}${vsPrev ? `, ${vsPrev}` : ''}` });
      } else if (ev.prTotal && !ev.milestone) {
        line.events.push({ kind: 'pr', text: `Больше всего за занятие: ${amount}`, sub: `${def.name}${kgText}: было ${amountText(ev.prTotal.was, def)} ${inSets(ev.prTotal.wasN)}` });
      }
      if (ev.repeat && !ev.milestone && !ev.prBest && !ev.prTotal) {
        line.events.push({ kind: 'repeat', text: `Результат воспроизведён: ${patternText(x.sets, def.measure)}`, sub: `${def.name}${kgText}: как ${fmtDate(ev.repeat.day)} — ${amount}` });
      }
      line.events.push({ kind: 'contribution', text: `${dayWord} ${amount}`, sub: `${def.name}${kgText}${vsPrev ? `: ${vsPrev}` : ''}` });
      line.events.forEach((e, i) => events.push({ ...e, ex: def.name, order: exercises.length, i }));
      exercises.push(line);
    }
    for (const x of unmatched) {
      exercises.push({ name: x.def.name, varName: x.def.unknown ? 'вариант не указан' : x.def.varName, unit: unitLabel(x.def),
        pattern: x.vals.map(v => fmtSetVal(v, x.def)).join(' / '), total: `${x.n} ${plural(x.n, PODHOD)}`, comparable: false, events: [] });
    }
  }
  events.sort((a, b) => (rank[a.kind] - rank[b.kind]) || (a.order - b.order) || (a.i - b.i));
  const totalSets = w.setCount;
  const exCount = exercises.length;
  let main = events[0] ?? null;
  if (main?.kind === 'contribution' && exCount > 1) {
    main = { kind: 'contribution', text: `${dayWord} ${totalSets} ${plural(totalSets, PODHOD)} в ${exCount} ${plural(exCount, ['упражнении', 'упражнениях', 'упражнениях'])}`, sub: exercises.map(x => `${x.name}: ${x.total}`).join(' · ') };
  }
  if (main?.kind === 'first' && exCount > 1 && events.filter(e => e.kind === 'first').length === exCount) {
    main = { kind: 'first', text: `Первое занятие: ${exCount} ${plural(exCount, ['упражнение', 'упражнения', 'упражнений'])}, ${totalSets} ${plural(totalSets, PODHOD)}`, sub: 'Исходная точка каждого ряда — дальше сравнение с ней' };
  }
  if (!main && totalSets) main = { kind: 'contribution', text: `${dayWord} ${totalSets} ${plural(totalSets, PODHOD)}`, sub: 'Без сравнения: вариант, вес или стороны не указаны' };
  const others = events.filter(e => e !== events[0] && e.kind !== 'contribution');
  // Вклад в неделю: тренировки и объём того же ряда за игровую неделю
  const wk = cWeekKey(w.day);
  const weekWorkouts = [...T.byDay].filter(([d]) => cWeekKey(d) === wk).reduce((t, [, l]) => t + l.length, 0);
  const firstKey = exercises.find(x => x.comparable)?.key;
  const s0 = firstKey ? T.series.get(firstKey) : null;
  const weekSeries = s0 ? s0.sessions.filter(x => cWeekKey(x.day) === wk) : [];
  const weekAmount = weekSeries.reduce((t, x) => t + x.total, 0);
  const week = {
    workouts: weekWorkouts,
    text: `Неделя: ${weekWorkouts} ${plural(weekWorkouts, WORKOUT)}${s0 ? ` · ${s0.def.name.toLowerCase()}: ${amountText(weekAmount, s0.def)}` : ''}`,
    goal: ctx.goalWorkouts ? goalText(weekWorkouts, ctx.goalWorkouts) : null,
  };
  if (main?.kind === 'contribution' && exCount === 1) main = { ...main, sub: `Вклад в неделю: ${s0 ? amountText(weekAmount, s0.def) : ''} за ${weekWorkouts} ${plural(weekWorkouts, WORKOUT)}` };
  return { w, main, others, exercises, week, totalSets };
}

function goalText(done, goal) {
  if (!goal) return null;
  if (goal === 1) return done >= 1 ? 'Запланированная тренировка недели выполнена' : 'Запланирована одна тренировка на этой неделе';
  const head = done <= 10 ? cap(wordF(done)) : String(done);
  return `${head} из ${goal <= 10 ? NUM_GEN_F[goal] : goal} запланированных тренировок на этой неделе`;
}

// ===== Неделя и награды =====
function readingDays(B) {
  const map = new Map();
  for (const d of B.byDay.values()) map.set(d.day, { unique: d.unique, reread: d.reread, count: d.reads.length });
  return map;
}

// Сетка недели: для каждого дня — число или null («нет записей»). Ноль — измеренный ноль.
function weekGrid(weekKey, T, B, today) {
  const rd = readingDays(B);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = cAddDays(weekKey, i);
    const w = T.byDay.get(d);
    const r = rd.get(d);
    days.push({ day: d, future: d > today, workouts: w ? w.length : null, pages: r ? r.unique : null, reread: r ? r.reread : null });
  }
  const sum = (k) => days.reduce((t, x) => t + (x[k] ?? 0), 0);
  return { weekKey, days, workouts: sum('workouts'), pages: sum('pages'), reread: sum('reread'),
    workoutDays: days.filter(x => x.workouts).length, readingDays: days.filter(x => x.pages !== null).length };
}

// XP и золото новых действий — вычисляются из журнала: исправления и отмены пересчитывают награду
function activityRewards(T, B) {
  const out = [];
  const rw = GROWTH_RULES.rewards;
  const perDay = new Map();
  for (const w of [...T.done].sort((a, b) => a.finishTs - b.finishTs)) {
    const n = perDay.get(w.day) ?? 0;
    if (n >= rw.workout.perDay) continue;
    perDay.set(w.day, n + 1);
    out.push({ kind: 'workout', id: w.id, day: w.day, ts: w.finishTs, xp: rw.workout.xp, gold: rw.workout.gold, stat: rw.workout.stat });
  }
  for (const d of B.byDay.values()) {
    const pages = d.unique + d.reread;
    const xp = Math.min(rw.reading.maxXpPerDay, Math.floor(pages * rw.reading.xpPerPage));
    if (xp <= 0) continue;
    const ts = Math.max(...d.reads.map(r => r.ts));
    out.push({ kind: 'reading', id: d.day, day: d.day, ts, xp, gold: Math.floor(xp * rw.reading.goldPerXp), stat: rw.reading.stat });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

// Последнее действие игрока (для экрана возвращения после паузы)
function lastActivityTs(log) {
  let t = 0;
  for (const e of log) {
    if (e.deleted) continue;
    const type = e.type ?? 'quest';
    if (type === 'quest' || type === 'care' || type === 'leisure' || (type === 'act' && ['read', 'wo-set', 'wo-finish', 'book-add'].includes(e.payload?.k))) {
      t = Math.max(t, e.ts);
    }
  }
  return t;
}

// ===== Цели и привычки =====
function computeGoals(log) {
  const goals = {};
  for (const e of actEvents(log, 'goal-')) goals[e.payload.goalId] = e.payload.value;
  return goals;
}

function computeHabits(log) {
  const map = new Map();
  for (const e of actEvents(log, 'habit-')) {
    const p = e.payload;
    if (p.off) map.delete(p.habitId);
    else map.set(p.habitId, { id: p.habitId, cat: p.cat, when: p.when, days: p.days, metric: p.metric, target: p.target, ts: map.get(p.habitId)?.ts ?? e.ts });
  }
  return map;
}

function habitName(h) {
  const cat = h.cat === 'any' ? 'Развлечения' : (LEISURE.categories.find(c => c.id === h.cat)?.name ?? h.cat);
  const parts = [cat];
  if (h.when === 'late') parts.push('поздно');
  if (h.days !== 'all') parts.push(HABIT_OPTIONS.days[h.days]);
  return parts.join(' · ');
}

// Минуты поведения по игровым дням: интервалы объединяются (одновременное не удваивается),
// режутся по 04:00 и, для «поздно», по окну 22:00–04:00. Дни с данными — дни с любой записью развлечений.
function habitDays(h, log) {
  const all = log.filter(e => !e.deleted && e.type === 'leisure');
  const daysWithData = new Set(all.map(e => cDayKey(e.start)));
  const ivs = all.filter(e => h.cat === 'any' || e.category === h.cat).map(e => [e.start, e.end]).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [s, e] of ivs) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  const minutes = new Map();
  for (const [s, e] of merged) {
    for (let d = cDayKey(s); cDayStart(d) < e; d = cAddDays(d, 1)) {
      let from = cDayStart(d);
      const to = cDayStart(cAddDays(d, 1));
      if (h.when === 'late') {
        const late = new Date(d + 'T12:00:00');
        late.setHours(22, 0, 0, 0);
        from = late.getTime();
      }
      const ov = Math.min(e, to) - Math.max(s, from);
      if (ov > 0) minutes.set(d, (minutes.get(d) ?? 0) + Math.round(ov / 60000));
    }
  }
  return { minutes, daysWithData };
}

function habitDayOk(h, day) {
  const wd = cWeekday(day);
  return h.days === 'all' || (h.days === 'workdays' ? wd >= 1 && wd <= 5 : wd === 0 || wd === 6);
}

// Сравнимые периоды: текущая неделя по сегодняшний день и те же дни прошлой недели; среднее четырёх полных недель
function habitStats(h, log, today) {
  const { minutes, daysWithData } = habitDays(h, log);
  const span = (from, to) => {
    let value = 0;
    let data = 0;
    let days = 0;
    for (let d = from; d <= to; d = cAddDays(d, 1)) {
      if (!habitDayOk(h, d)) continue;
      days++;
      if (daysWithData.has(d)) data++;
      const m = minutes.get(d) ?? 0;
      value += h.metric === 'minutes' ? m : (m > 0 ? 1 : 0);
    }
    return { value, data, days };
  };
  const wk = cWeekKey(today);
  const offset = Math.round((new Date(today + 'T12:00:00') - new Date(wk + 'T12:00:00')) / 86400000);
  const cur = span(wk, today);
  const prev = span(cAddDays(wk, -7), cAddDays(wk, -7 + offset));
  const full = [1, 2, 3, 4].map(i => span(cAddDays(wk, -7 * i), cAddDays(wk, -7 * i + 6)));
  const withData = full.filter(x => x.data > 0);
  const avg = withData.length ? Math.round(withData.reduce((t, x) => t + x.value, 0) / withData.length) : null;
  return { cur, prev, avg, avgWeeks: withData.length, target: h.target };
}


// ===== Этапы проектов: когда завершены =====
// Последнее событие stage-done каждого этапа решает его состояние; день — игровой день этого события.
function stageDoneInfo(log) {
  const map = new Map();
  const evs = log.filter(e => !e.deleted && e.type === 'plan' && e.payload?.op === 'stage-done').sort(actOrder);
  for (const e of evs) map.set(e.payload.stageId, { projectId: e.payload.projectId, done: e.payload.done, ts: e.ts, day: cDayKey(e.ts), entryId: e.id });
  return map;
}

// ===== Квесты — долгие цели =====
// Прогресс выводится из фактов (закладки, завершённые тренировки, этапы): исправление факта пересчитывает
// и прогресс, и дату выполнения. Одно действие может продвинуть несколько целей.
function computeQuests(log, T, B, projects, stages) {
  const map = new Map();
  for (const e of actEvents(log, 'quest-')) {
    const p = e.payload;
    if (p.k === 'quest-add') {
      if (map.has(p.questId)) continue;
      map.set(p.questId, { id: p.questId, type: p.type, name: p.name, note: p.note ?? '', status: 'active', created: e.ts,
        createdDay: cDayKey(e.ts), bookId: p.bookId, target: p.target ?? null, startPage: p.startPage ?? 0,
        exId: p.exId, varId: p.varId, kg: p.kg, n: p.n, m: p.m, projectId: p.projectId });
    } else {
      const q = map.get(p.questId);
      if (q) q[p.field] = p.value;
    }
  }
  for (const q of map.values()) evaluateQuest(q, T, B, projects, stages);
  return map;
}

function evaluateQuest(q, T, B, projects, stages) {
  q.done = false;
  q.doneDay = null;
  q.doneTs = null;
  q.source = null;
  if (q.type === 'read') {
    const b = B.books.get(q.bookId);
    q.book = b ?? null;
    if (!b) { q.progress = 'Книга не найдена'; q.next = null; return q; }
    const target = Math.min(q.target ?? b.pages, b.pages);
    q.targetPage = target;
    const cur = Math.min(b.maxPos, target);
    q.cur = cur;
    q.left = Math.max(0, target - b.maxPos);
    q.during = Math.max(0, b.maxPos - Math.max(q.startPage, b.start));
    q.ratio = target > 0 ? cur / target : 0;
    q.progress = `${cur} / ${target}, осталось ${q.left}`;
    const hit = b.reads.filter(r => !r.del).find(r => r.after && r.after.max >= target);
    if (b.maxPos >= target) {
      q.done = true;
      q.doneDay = hit?.day ?? cDayKey(b.created);
      q.doneTs = hit?.ts ?? b.created;
      q.source = hit ? { read: hit.id } : null;
    }
    q.next = q.done ? null : `Читать «${b.title}» с с. ${b.position}`;
  } else if (q.type === 'skill') {
    const def = resolveDef(T.catalog, q.exId, q.varId);
    q.def = def;
    const s = T.series.get(seriesKey(def, def.measure === 'load' ? q.kg : undefined));
    const sessions = s ? s.sessions : [];
    let best = 0;
    let bestRec = null;
    for (const x of sessions) {
      const c = Math.min(q.n, x.sets.filter(v => v >= q.m).length);
      if (c > best) { best = c; bestRec = x; }
      if (!q.done && c >= q.n) {
        q.done = true;
        q.doneDay = x.day;
        q.doneTs = x.ts;
        q.source = { wo: x.woId };
      }
    }
    q.cur = best;
    q.ratio = best / q.n;
    q.best = bestRec;
    q.progress = `${best} из ${q.n} ${q.n === 1 ? 'подхода' : 'подходов'} ${poWord(q.m, def.measure)}${best && bestRec ? ` (лучшее — ${fmtDate(bestRec.day)})` : ''}`;
    q.condition = `${setsWord(q.n)} ${poWord(q.m, def.measure)} в одной тренировке · ${def.name}, ${def.varName.toLowerCase()}${def.measure === 'load' && q.kg !== undefined ? `, ${fmtNum(q.kg)} кг` : ''}`;
    q.next = q.done ? null : `Тренировка: ${def.name.toLowerCase()} (${def.varName.toLowerCase()})`;
  } else {
    const proj = projects.get(q.projectId);
    q.project = proj ?? null;
    if (!proj) { q.progress = 'Проект не найден'; q.next = null; return q; }
    const list = proj.list;
    const doneCount = list.filter(st => st.done).length;
    q.cur = doneCount;
    q.ratio = list.length ? doneCount / list.length : 0;
    q.progress = `${doneCount} из ${list.length} ${plural(list.length, ['этапа', 'этапов', 'этапов'])}`;
    q.nextStage = list.find(st => !st.done) ?? null;
    q.next = q.nextStage ? q.nextStage.name : null;
    if (list.length && doneCount === list.length) {
      const last = list.map(st => stages.get(st.id)).filter(Boolean).sort((a, b) => b.ts - a.ts)[0];
      q.done = true;
      q.doneDay = last?.day ?? q.createdDay;
      q.doneTs = last?.ts ?? q.created;
      q.source = { project: proj.id };
    }
  }
  return q;
}

// Цель «Навык», уже выполненная по истории: первая подходящая тренировка (для предупреждения при создании)
function skillAlreadyDone(T, exId, varId, kg, n, m) {
  const def = resolveDef(T.catalog, exId, varId);
  const s = T.series.get(seriesKey(def, def.measure === 'load' ? kg : undefined));
  return s?.sessions.find(x => x.sets.filter(v => v >= m).length >= n) ?? null;
}

// ===== Дни развития =====
// День засчитывается один раз, если есть реальное чтение (страницы или старый квест чтения), непустая
// завершённая тренировка, завершённый этап проекта или выполненный шаблон плана. План, вход, уход
// и получение достижения день не засчитывают.
function computeDays(log, T, B, projects, stages) {
  const days = new Map();
  const day = d => {
    if (!days.has(d)) days.set(d, { day: d, reading: new Map(), workouts: [], stages: [], actions: [], dev: false });
    return days.get(d);
  };
  for (const [d, rec] of B.byDay) {
    for (const r of rec.reads) {
      const x = day(d).reading.get(r.bookId) ?? { bookId: r.bookId, unique: 0, reread: 0, lastReadId: null };
      x.unique += r.unique;
      x.reread += r.reread;
      x.lastReadId = r.id;
      day(d).reading.set(r.bookId, x);
    }
  }
  for (const [d, list] of T.byDay) {
    for (const rec of list) {
      if (rec.kind === 'workout') {
        const w = T.map.get(rec.id);
        day(d).workouts.push({ id: w.id, sets: w.setCount, ex: w.itemList.filter(it => it.active.length).length, legacy: false });
      } else {
        day(d).workouts.push({ id: rec.id, legacy: true, prog: rec.prog, questId: rec.questId });
      }
    }
  }
  for (const [stageId, st] of stages) {
    if (!st.done) continue;
    const proj = projects.get(st.projectId);
    const stage = proj?.stages.get(stageId);
    if (!stage || stage.removed) continue;
    day(st.day).stages.push({ projectId: st.projectId, stageId, name: stage.name, project: proj.name });
  }
  for (const e of log) {
    if (e.deleted || (e.type ?? 'quest') !== 'quest') continue;
    if (LEGACY_WORKOUT_QUESTS.includes(e.questId)) continue; // это тренировки — уже учтены выше, один раз
    const reading = LEGACY_READING_QUESTS.includes(e.questId);
    if (!reading && !PLAN_TEMPLATES.includes(e.questId)) continue;
    const q = QUESTS.find(x => x.id === e.questId);
    day(e.payload?.gameDay ?? cDayKey(e.ts)).actions.push({ id: e.id, questId: e.questId, name: e.payload?.names?.project ? `${e.payload.names.project} › ${e.payload.names.stage}` : (q?.name ?? e.questId), reading });
  }
  for (const d of days.values()) {
    const pages = [...d.reading.values()].reduce((t, x) => t + x.unique + x.reread, 0);
    d.pages = pages;
    d.dev = pages > 0 || d.workouts.length > 0 || d.stages.length > 0 || d.actions.length > 0;
  }
  return days;
}

// Строки итога дня: конкретные факты
function dayLines(d, B) {
  if (!d) return [];
  const out = [];
  for (const x of d.reading.values()) {
    const b = B.books.get(x.bookId);
    const n = x.unique + x.reread;
    if (!n && !x.unique) continue;
    out.push({ kind: 'read', id: x.lastReadId, text: `${x.unique} ${plural(x.unique, PAGE)} «${b?.title ?? 'книга'}»${x.reread ? `, перечитано ${x.reread}` : ''}` });
  }
  for (const w of d.workouts) {
    out.push(w.legacy
      ? { kind: 'legacy', id: w.id, text: w.prog ? 'Тренировка по старой программе' : 'Тренировка (старый квест)' }
      : { kind: 'wo', id: w.id, text: `${w.ex} ${plural(w.ex, ['упражнение', 'упражнения', 'упражнений'])}, ${w.sets} ${plural(w.sets, PODHOD)}` });
  }
  for (const st of d.stages) out.push({ kind: 'stage', id: st.stageId, text: st.name, sub: st.project });
  for (const a of d.actions) out.push({ kind: 'action', id: a.id, text: a.reading ? `${a.name} (без страниц)` : a.name });
  return out;
}

// ===== Достижения 2.0 =====
// Дата и основание — факт, на котором условие выполнилось. Отмена факта сдвигает или снимает достижение.
function computeFeats(T, B, Q, days, projects, stages) {
  const workoutRecs = [...T.byDay].flatMap(([d, l]) => l.map(r => ({ ...r, day: d }))).sort((a, b) => (a.ts - b.ts) || (a.id < b.id ? -1 : 1));
  const reads = [...B.reads.values()].filter(r => !r.del && r.pages > 0).sort((a, b) => a.ts - b.ts);
  const src = rec => rec.kind === 'workout' ? { wo: rec.id } : rec.kind === 'quest' ? { quest: rec.id } : null;
  return FEATS.map(f => {
    const c = f.cond;
    let hit = null;
    let cur = 0;
    if (c.type === 'reads') {
      cur = reads.length;
      const r = reads[c.count - 1];
      if (r) hit = { day: r.day, ts: r.ts, source: { read: r.id } };
    } else if (c.type === 'pages') {
      let sum = 0;
      for (const r of reads) {
        sum += r.unique;
        if (!hit && sum >= c.count) hit = { day: r.day, ts: r.ts, source: { read: r.id } };
      }
      cur = sum;
    } else if (c.type === 'booksFinished') {
      const fin = B.list.filter(b => b.finishedRead).map(b => b.finishedRead).sort((a, b) => a.ts - b.ts);
      cur = fin.length;
      const r = fin[c.count - 1];
      if (r) hit = { day: r.day, ts: r.ts, source: { read: r.id } };
    } else if (c.type === 'workouts') {
      cur = workoutRecs.length;
      const r = workoutRecs[c.count - 1];
      if (r) hit = { day: r.day, ts: r.ts, source: src(r) };
    } else if (c.type === 'workoutsInMonth') {
      const byMonth = new Map();
      for (const r of workoutRecs) {
        const m = r.day.slice(0, 7);
        byMonth.set(m, (byMonth.get(m) ?? 0) + 1);
        cur = Math.max(cur, byMonth.get(m));
        if (!hit && byMonth.get(m) >= c.count) hit = { day: r.day, ts: r.ts, source: src(r) };
      }
    } else if (c.type === 'nxm') {
      const cand = [...T.series.values()].filter(s => s.def.exId === c.exId).flatMap(s => s.sessions)
        .filter(x => x.sets.filter(v => v >= c.m).length >= c.n).sort((a, b) => a.ts - b.ts);
      if (cand[0]) hit = { day: cand[0].day, ts: cand[0].ts, source: { wo: cand[0].woId } };
      cur = cand.length ? c.n : 0;
    } else if (c.type === 'questsDone') {
      const done = [...Q.values()].filter(q => q.done).sort((a, b) => a.doneTs - b.doneTs);
      cur = done.length;
      const q = done[c.count - 1];
      if (q) hit = { day: q.doneDay, ts: q.doneTs, source: { quest: q.id } };
    } else if (c.type === 'projectsDone') {
      const done = [...projects.values()].filter(p => p.complete).map(p => {
        const last = p.list.map(st => stages.get(st.id)).filter(Boolean).sort((a, b) => b.ts - a.ts)[0];
        return { p, day: last?.day, ts: last?.ts ?? 0 };
      }).filter(x => x.day).sort((a, b) => a.ts - b.ts);
      cur = done.length;
      const x = done[c.count - 1];
      if (x) hit = { day: x.day, ts: x.ts, source: { project: x.p.id } };
    } else if (c.type === 'devDays') {
      const list = [...days.values()].filter(d => d.dev).map(d => d.day).sort();
      cur = list.length;
      const d = list[c.count - 1];
      if (d) hit = { day: d, ts: cDayStart(d), source: { day: d } };
    }
    return { ...f, unlocked: Boolean(hit), cur: Math.min(cur, c.count ?? 1), target: c.count ?? c.n, ...(hit ?? {}) };
  });
}
