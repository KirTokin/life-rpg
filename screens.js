// ===== Life RPG 2.0: экраны =====
// «Сегодня» (книга, тренировка, возвращение, цели, подсказки), поток действия (занятие, итог, полка),
// «Герой» (ветки развития, неделя, фото, привычки). Данные — журнал и проекции core.js; запись — writeActs.

const PODHOD_FORMS = ['подход', 'подхода', 'подходов'];
const PAGE_FORMS = ['страница', 'страницы', 'страниц'];

// Состояние интерфейса потока: введённое, ошибки, раскрытые формы. Переживает перерисовку.
const S = {
  inputs: new Map(),     // data-fkey → введённое значение (до сохранения)
  errors: {},            // ключ поля → текст ошибки рядом с полем
  busy: false,
  picker: false,         // выбор упражнения открыт
  custom: false,         // форма своего упражнения
  editSet: null,         // setId, открытый для исправления
  editTarget: null,      // itemId, у которого правится ориентир
  readBack: null,        // { bookId, page } — ввод меньше закладки: ждём выбор «исправить» или «перечитывание»
  editRead: null,        // readId, открытый для исправления
  addBook: false,
  editBook: null,
  photos: { list: [], loaded: false, error: '', urls: new Map(), busy: false, a: '', b: '' },
};

function now() { return Date.now(); }
function todayKey() { return gameDayKey(Date.now()); }
function inputVal(fkey, fallback = '') { return S.inputs.has(fkey) ? S.inputs.get(fkey) : fallback; }
function errLine(key) { return S.errors[key] ? html`<p class="field-error" role="alert">⚠️ ${S.errors[key]}</p>` : ''; }

// Поле числа с кнопками −/+ (удобно одной рукой). Значение — текст, разбирается при сохранении.
function numField(fkey, { label, placeholder = '', decimal = false, value, unit = '', id } = {}) {
  const v = value ?? inputVal(fkey);
  const fid = id ?? `f-${fkey.replace(/[^a-z0-9]/gi, '-')}`;
  return html`
    <div class="num-field">
      <label for="${fid}">${label}${unit ? html` <span class="unit">${unit}</span>` : ''}</label>
      <div class="num">
        <button type="button" class="step" data-a="step" data-fkey="${fkey}" data-delta="${decimal ? -0.5 : -1}" aria-label="Уменьшить: ${label}">−</button>
        <input id="${fid}" type="text" inputmode="${decimal ? 'decimal' : 'numeric'}" ${decimal ? '' : 'pattern="[0-9]*"'} autocomplete="off"
          data-fkey="${fkey}" value="${v}" placeholder="${placeholder}" enterkeyhint="done">
        <button type="button" class="step" data-a="step" data-fkey="${fkey}" data-delta="${decimal ? 0.5 : 1}" aria-label="Увеличить: ${label}">+</button>
      </div>
    </div>`;
}

function parseNum(raw, { decimal = false } = {}) {
  const v = String(raw ?? '').trim().replace(',', '.');
  if (v === '') return null;
  if (!/^\d+([.]\d+)?$/.test(v)) return NaN;
  const n = Number(v);
  return decimal ? Math.round(n * 10) / 10 : (Number.isInteger(n) ? n : NaN);
}

// ===== Навигация потока =====
function openFlow(kind, params = {}) {
  const back = ui.screen === 'flow' ? (ui.flow?.back ?? 'today') : ui.screen;
  ui.flow = { kind, ...params, back };
  ui.screen = 'flow';
  S.errors = {};
  S.picker = false;
  S.custom = false;
  S.editSet = null;
  S.editRead = null;
  S.readBack = null;
  saveUi();
  applyUi();
  render();
  window.scrollTo(0, 0);
  document.getElementById('flow')?.focus({ preventScroll: true });
}

function closeFlow(to) {
  ui.screen = to ?? ui.flow?.back ?? 'today';
  if (ui.screen === 'flow') ui.screen = 'today';
  ui.flow = null;
  saveUi();
  applyUi();
  render();
  window.scrollTo(0, 0);
}

function goHero(anchor) {
  ui.flow = null;
  ui.screen = 'hero';
  if (anchor) ui.open[anchor] = true;
  saveUi();
  applyUi();
  render();
  const el = anchor ? document.getElementById(anchor) : null;
  if (el) el.scrollIntoView({ block: 'start' });
  else window.scrollTo(0, 0);
}

// Выбор одного варианта в диалоге страницы. Promise<значение | null>.
function chooseOne(text, options) {
  return new Promise(resolve => {
    const box = document.getElementById('dlg');
    const actions = box.querySelector('.dlg-actions');
    const saved = [...actions.childNodes];
    document.getElementById('dlg-text').textContent = text;
    actions.replaceChildren();
    actions.classList.add('column');
    const done = (v) => {
      box.hidden = true;
      actions.classList.remove('column');
      actions.replaceChildren(...saved);
      box.onkeydown = null;
      resolve(v);
    };
    for (const o of options) {
      const b = document.createElement('button');
      b.className = `btn ${o.primary ? 'primary' : ''}`;
      b.textContent = o.label;
      b.onclick = () => done(o.value);
      actions.append(b);
    }
    const c = document.createElement('button');
    c.className = 'btn';
    c.textContent = 'Отмена';
    c.onclick = () => done(null);
    actions.append(c);
    box.onkeydown = (e) => { if (e.key === 'Escape') done(null); };
    box.hidden = false;
    actions.querySelector('button')?.focus();
  });
}

// ===== План дня: пункты и их состояние =====
// Пункт закрывается фактом: тренировка — завершённым занятием, связанным с пунктом (pickId); книга — чтением
// этой книги в тот день; цель — продвижением цели в тот день; этап — его завершением; шаблон — выполнением квеста.
function isWorkoutPick(p) {
  return p.ref.kind === 'workout' || (p.ref.kind === 'quest' && QUESTS.find(q => q.id === p.ref.questId)?.program);
}

function pickState(p, v, day) {
  const T = v.training;
  const d = v.days.get(day);
  if (isWorkoutPick(p)) {
    const linked = T.list.filter(w => w.pickId === p.pickId);
    const done = linked.find(w => w.status === 'done');
    const open = linked.find(w => w.status === 'open');
    return { done: Boolean(done), open, wo: done, text: done ? `Сделано: ${workoutSummary(T, done.id)?.main?.text ?? ''}` : open ? 'Занятие идёт' : 'Можно начать в любой момент' };
  }
  if (p.ref.kind === 'book') {
    const x = d?.reading.get(p.ref.bookId);
    const b = v.books.books.get(p.ref.bookId);
    return { done: Boolean(x && x.unique + x.reread > 0), text: x ? `Сегодня +${x.unique} ${plural(x.unique, PAGE_FORMS)}` : b ? `Закладка: с. ${b.position} из ${b.pages}` : 'Книга не найдена', readId: x?.lastReadId };
  }
  if (p.ref.kind === 'goal') {
    const q = v.questGoals.get(p.ref.goalId);
    if (!q) return { done: false, text: 'Цель не найдена' };
    let done = false;
    if (q.type === 'read') { const x = d?.reading.get(q.bookId); done = Boolean(x && x.unique > 0); }
    else if (q.type === 'skill') done = T.done.some(w => w.day === day && w.itemList.some(it => it.exId === q.exId && it.varId === q.varId && it.active.length));
    else done = Boolean(d?.stages.some(st => st.projectId === q.projectId));
    return { done, text: q.done ? `Цель выполнена · ${q.progress}` : `${q.progress}${q.next ? ` · дальше: ${q.next}` : ''}` };
  }
  if (p.ref.kind === 'stage') {
    const st = v.projects.get(p.ref.projectId)?.stages.get(p.ref.stageId);
    return { done: Boolean(st?.done), text: st?.done ? 'Этап готов' : 'Этап в работе' };
  }
  const n = (d?.actions ?? []).filter(a => a.questId === p.ref.questId).length;
  return { done: n > 0, text: n ? 'Выполнено' : '' };
}

// Пункты-тренировки дня без связанного занятия (ни идущего, ни завершённого)
function freeWorkoutPicks(v, day) {
  return picksForDay(day).filter(p => isWorkoutPick(p) && !v.training.list.some(w => w.pickId === p.pickId && (w.status === 'open' || w.status === 'done')));
}

function pickLabel(p, v) {
  if (p.ref.kind === 'workout') return 'Тренировка';
  if (p.ref.kind === 'book') return `Чтение: «${v.books.books.get(p.ref.bookId)?.title ?? 'книга'}»`;
  if (p.ref.kind === 'goal') return `Цель: ${v.questGoals.get(p.ref.goalId)?.name ?? '—'}`;
  if (p.ref.kind === 'stage') {
    const proj = v.projects.get(p.ref.projectId);
    return `Этап: ${proj?.stages.get(p.ref.stageId)?.name ?? '—'}`;
  }
  const q = QUESTS.find(x => x.id === p.ref.questId);
  return q?.program ? (WORKOUT_PROGRAMS[q.program]?.name ?? q.name) : (q?.name ?? p.ref.questId);
}

async function addPlanItem(ref) {
  const day = todayKey();
  if (ref.kind === 'workout') ref = { kind: 'workout', slot: crypto.randomUUID().slice(0, 12) };
  if (picksForDay(day).some(p => refKey(p.ref) === refKey(ref))) {
    showMessage('Это уже в плане на сегодня');
    return;
  }
  S.planAdd = false;
  await writePlanEvent({ op: 'pick-add', pickId: crypto.randomUUID(), day, ref }, 'Добавлено в план на сегодня. Это намерение, не обязательство');
}

// ===== Занятия: запуск =====
function newItem(exId, varId, extra = {}) {
  return { itemId: crypto.randomUUID(), exId, varId, ...extra };
}

// Ориентир для нового пункта занятия: по ряду упражнения-варианта и последнему весу
function itemTarget(T, exId, varId) {
  const def = resolveDef(T.catalog, exId, varId);
  const s = itemSeries(T, def, def.measure === 'load' ? lastKg(T, def) : undefined);
  const o = s?.outlook;
  return o && o.kind !== 'new' ? o.target : undefined;
}

// Последний использованный вариант упражнения (программа берёт его вместо варианта по умолчанию)
function lastVariant(T, exId) {
  let best = null;
  for (const s of T.series.values()) {
    if (s.def.exId !== exId) continue;
    const last = s.sessions[s.sessions.length - 1];
    if (!best || last.ts > best.ts) best = { ts: last.ts, varId: s.def.varId };
  }
  return best?.varId ?? null;
}

async function startWorkout({ src, ref, pickId, items: given } = {}) {
  if (S.busy) return false;
  absorbDisk();
  const v = getState();
  const T = v.training;
  const open = T.open.find(w => w.day === todayKey()) ?? T.open[0];
  if (open) {
    openFlow('workout', { woId: open.id });
    showMessage('Занятие уже идёт — продолжаем его');
    return true;
  }
  let items = given ?? [];
  if (src === 'program') {
    const pr = WORKOUT_PROGRAMS[ref];
    if (!pr) return false;
    items = pr.items.map(i => {
      const varId = lastVariant(T, i.exId) ?? i.varId;
      return newItem(i.exId, varId, { sets: pr.sets, target: itemTarget(T, i.exId, varId) });
    });
  } else if (src === 'repeat') {
    const last = T.map.get(ref);
    if (!last) return false;
    // Состав и подсказки прошлого занятия; выполненные подходы не копируются
    items = last.itemList.filter(it => !it.removed && it.active.length).map(it => {
      const target = it.active.map(s => setScalar(s.val, it.def)).filter(x => x !== null);
      return newItem(it.exId, it.varId, { sets: it.active.length, ...(target.length ? { target } : {}) });
    });
  } else if (src === 'template') {
    const t = T.templates.get(ref);
    if (!t) return false;
    items = t.items.map(i => newItem(i.exId, i.varId, { ...(i.sets ? { sets: i.sets } : {}), target: itemTarget(T, i.exId, i.varId) }));
  }
  items = items.map(i => (i.target === undefined ? (({ target, ...rest }) => rest)(i) : i));
  // Связь с пунктом плана: один свободный пункт-тренировка — связать; несколько — спросить, какой закрыть
  if (!pickId) {
    const free = freeWorkoutPicks(v, todayKey());
    if (free.length === 1) pickId = free[0].pickId;
    else if (free.length > 1) {
      const choice = await chooseOne('В плане несколько тренировок. Какой пункт закрыть этим занятием?',
        [...free.map((p, i) => ({ label: `${pickLabel(p, v)} №${i + 1}`, value: p.pickId, primary: i === 0 })), { label: 'Ни один — отдельное занятие', value: '-' }]);
      if (choice === null) return false;
      if (choice !== '-') pickId = choice;
    }
  }
  const woId = crypto.randomUUID();
  const payload = { k: 'wo-start', woId, day: todayKey(), src, items };
  if (ref && src !== 'free') payload.ref = ref;
  if (pickId) payload.pickId = pickId;
  S.busy = true;
  const saved = await writeActs([payload], { quiet: true });
  S.busy = false;
  if (!saved) return false;
  S.picker = !items.length;
  openFlow('workout', { woId });
  if (!items.length) S.picker = true;
  render();
  return true;
}

// ===== Занятия: действия =====
function currentWorkout() {
  return getState().training.map.get(ui.flow?.woId) ?? null;
}

function setFields(def) {
  if (def.sides === 'lr') return def.measure === 'time' ? ['l', 'r'] : ['l', 'r'];
  return [MEASURES[def.measure].field];
}

// Подсказка значения следующего подхода: ориентир, иначе прошлое сопоставимое занятие. Не факт, пока не подтверждена.
function setHint(T, w, it) {
  const n = it.active.length;
  const def = it.def;
  const kgHint = def.measure === 'load' ? (it.active[n - 1]?.val.kg ?? lastKg(T, def)) : undefined;
  const s = itemSeries(T, def, kgHint);
  const prevVals = s ? s.sessions.filter(x => x.woId !== w.id).slice(-1)[0]?.vals : null;
  const tgt = it.target?.[n] ?? it.target?.[it.target.length - 1];
  const prevVal = prevVals?.[n] ?? prevVals?.[prevVals.length - 1] ?? null;
  const hint = {};
  if (def.sides === 'lr') {
    if (prevVal) { hint.l = prevVal.l; hint.r = prevVal.r; }
    if (tgt !== undefined) { hint.l = Math.max(hint.l ?? 0, tgt); hint.r = Math.max(hint.r ?? 0, tgt); }
  } else {
    const f = MEASURES[def.measure].field;
    const pv = prevVal?.[f];
    hint[f] = tgt ?? pv;
  }
  if (kgHint !== undefined) hint.kg = kgHint;
  return { hint, source: tgt !== undefined ? 'ориентир' : prevVal ? 'как в прошлый раз' : null };
}

// Значения подхода: введённое игроком, а пустые поля — из показанной подсказки (кнопка показывает итог явно)
function collectSet(prefix, def, hint) {
  const val = {};
  const errs = [];
  for (const f of [...setFields(def), ...(def.measure === 'load' ? ['kg'] : [])]) {
    const raw = inputVal(`${prefix}:${f}`);
    let n = parseNum(raw, { decimal: f === 'kg' });
    if (n === null) n = hint?.[f] ?? null;
    if (n === null || n === undefined) { errs.push(f === 'kg' ? 'Укажи вес одной гантели' : 'Введи число'); continue; }
    if (Number.isNaN(n)) { errs.push('Только число, без букв и минуса'); continue; }
    if (f === 'kg' && (n < 0 || n > 500)) { errs.push('Вес — от 0 до 500 кг'); continue; }
    if (f !== 'kg' && (n < 1 || n > (f === 'sec' || def.measure === 'time' ? 86400 : 999))) { errs.push(f === 'sec' || def.measure === 'time' ? 'Секунды — от 1' : 'Повторы — от 1 до 999'); continue; }
    val[f] = n;
  }
  return { val, error: errs[0] ?? null };
}

function setButtonLabel(prefix, def, hint, n) {
  const { val, error } = collectSet(prefix, def, hint);
  if (error) return `✓ Записать подход ${n}`;
  const typed = setFields(def).some(f => inputVal(`${prefix}:${f}`) !== '');
  return `✓ Подход ${n}: ${fmtSetVal(val, def)}${typed ? '' : ' — подтвердить'}`;
}

async function confirmSet(itemId) {
  if (S.busy) return;
  const w = currentWorkout();
  const T = getState().training;
  const it = w?.items.get(itemId);
  if (!w || !it || (w.status !== 'open')) return;
  const { hint } = setHint(T, w, it);
  const prefix = `wo:${w.id}:${itemId}`;
  const { val, error } = collectSet(prefix, it.def, hint);
  if (error) {
    S.errors[prefix] = error;
    render();
    return;
  }
  delete S.errors[prefix];
  S.busy = true;
  const saved = await writeActs([{ k: 'wo-set', woId: w.id, setId: crypto.randomUUID(), itemId, val }], { quiet: true });
  S.busy = false;
  if (saved) {
    for (const f of ['reps', 'sec', 'l', 'r']) S.inputs.delete(`${prefix}:${f}`); // вес остаётся для следующего подхода
    if (val.kg !== undefined) S.inputs.set(`${prefix}:kg`, String(val.kg).replace('.', ','));
    showMessage(`Подход сохранён: ${fmtSetVal(val, it.def)}`);
  }
  render();
  document.querySelector(`[data-set-btn="${CSS.escape(prefix)}"]`)?.focus({ preventScroll: true });
}

async function fixSet(setId, del) {
  const w = currentWorkout();
  if (!w) return;
  const set = w.setMap.get(setId);
  const it = set && w.items.get(set.itemId);
  if (!it) return;
  if (del) {
    if (!(await ask(`Убрать подход ${fmtSetVal(set.val, it.def)} из упражнения «${it.def.name}»? Итог занятия пересчитается.`, { ok: 'Убрать подход', danger: true }))) return;
    if (await writeActs([{ k: 'wo-set-fix', woId: w.id, setId, del: true }])) {
      S.editSet = null;
      showMessage('Подход убран, итог пересчитан');
    }
    render();
    return;
  }
  const prefix = `fix:${setId}`;
  const { val, error } = collectSet(prefix, it.def, set.val);
  if (error) {
    S.errors[prefix] = error;
    render();
    return;
  }
  if (await writeActs([{ k: 'wo-set-fix', woId: w.id, setId, val }])) {
    S.editSet = null;
    delete S.errors[prefix];
    showMessage(`Подход исправлен: ${fmtSetVal(val, it.def)}`);
  }
  render();
}

async function itemAction(op, itemId) {
  const w = currentWorkout();
  const it = w?.items.get(itemId);
  if (!it) return;
  const list = w.itemList.filter(x => !x.removed);
  const i = list.indexOf(it);
  if (op === 'up' || op === 'down') {
    const other = list[op === 'up' ? i - 1 : i + 1];
    if (!other) return;
    const neighbor = list[op === 'up' ? i - 2 : i + 2];
    const pos = neighbor ? (other.pos + neighbor.pos) / 2 : other.pos + (op === 'up' ? -1 : 1);
    await writeActs([{ k: 'wo-item', woId: w.id, itemId, op: 'move', pos }]);
  } else if (op === 'remove') {
    if (it.active.length) {
      const vals = it.active.map(s => fmtSetVal(s.val, it.def)).join(', ');
      const ok = await ask(`Убрать «${it.def.name}» из занятия? Будут убраны ${it.active.length} ${plural(it.active.length, PODHOD_FORMS)}: ${vals}. Подходы других упражнений не изменятся.`,
        { ok: 'Убрать упражнение и подходы', danger: true });
      if (!ok) return;
    }
    if (await writeActs([{ k: 'wo-item', woId: w.id, itemId, op: 'remove' }])) showMessage(`«${it.def.name}» убрано из занятия`);
  } else if (op === 'skip' || op === 'unskip') {
    await writeActs([{ k: 'wo-item', woId: w.id, itemId, op }]);
  }
  render();
}

async function addExercise(exId, varId) {
  const w = currentWorkout();
  if (!w) return;
  const T = getState().training;
  const target = itemTarget(T, exId, varId);
  const itemId = crypto.randomUUID();
  const payload = { k: 'wo-item', woId: w.id, itemId, op: 'add', exId, varId };
  const extra = target ? [{ k: 'wo-item', woId: w.id, itemId, op: 'target', target }] : [];
  if (await writeActs([payload, ...extra])) {
    S.picker = false;
    S.custom = false;
    render();
    document.querySelector(`[data-item-card="${itemId}"]`)?.scrollIntoView({ block: 'center' });
    document.querySelector(`[data-item-card="${itemId}"] input`)?.focus({ preventScroll: true });
  }
}

async function addCustomExercise(form) {
  const name = form.name.value.trim();
  if (!name) {
    S.errors.custom = 'Напиши название упражнения';
    render();
    return;
  }
  const exId = `c-${crypto.randomUUID().slice(0, 8)}`;
  const w = currentWorkout();
  const payloads = [{ k: 'ex-add', exId, name: name.slice(0, 80), measure: form.measure.value, sides: form.sides.value }];
  if (w) payloads.push({ k: 'wo-item', woId: w.id, itemId: crypto.randomUUID(), op: 'add', exId, varId: 'std' });
  if (await writeActs(payloads)) {
    delete S.errors.custom;
    S.custom = false;
    S.picker = false;
    showMessage(`Упражнение «${name}» добавлено в каталог`);
  }
  render();
}

async function setTarget(itemId, raw) {
  const w = currentWorkout();
  if (!w) return;
  const nums = String(raw).split(/[^0-9]+/).filter(Boolean).map(Number);
  if (!nums.length || nums.length > 20 || nums.some(n => !Number.isInteger(n) || n < 1 || n > 86400)) {
    S.errors[`target:${itemId}`] = 'Ориентир — числа через пробел или «/», например 8 8 8';
    render();
    return;
  }
  delete S.errors[`target:${itemId}`];
  if (await writeActs([{ k: 'wo-item', woId: w.id, itemId, op: 'target', target: nums }])) S.editTarget = null;
  render();
}

async function finishWorkout() {
  const w = currentWorkout();
  if (!w || w.status !== 'open' || S.busy) return;
  if (!w.setCount) {
    if (!(await ask('В занятии нет подтверждённых подходов. Закрыть без записи? Статистики и наград не будет.', { ok: 'Закрыть без записи' }))) return;
    if (await writeActs([{ k: 'wo-discard', woId: w.id }], { quiet: true })) {
      showMessage('Пустое занятие закрыто без записи');
      closeFlow('today');
    }
    return;
  }
  const before = getState();
  S.busy = true;
  const saved = await writeActs([{ k: 'wo-finish', woId: w.id }], { quiet: true });
  S.busy = false;
  if (!saved) { render(); return; }
  const after = getState();
  const fin = after.training.map.get(w.id);
  // Двойное завершение (две вкладки): итог один — тот, что уже сохранён
  if (fin.finishEv.id !== saved[0].id) showMessage('Занятие уже было завершено — показан сохранённый итог');
  const notes = celebrate(before, after);
  if (notes.length) showMessage(notes.join(' · '));
  ui.flow = { kind: 'wo-sum', woId: w.id, back: 'today' };
  saveUi();
  render();
  window.scrollTo(0, 0);
}

async function saveTemplate(woId) {
  const T = getState().training;
  const w = T.map.get(woId);
  if (!w) return;
  const items = w.itemList.filter(it => !it.removed && !it.skipped).map(it => ({ exId: it.exId, varId: it.varId, ...(it.active.length ? { sets: Math.min(it.active.length, 20) } : {}) }));
  if (!items.length) return;
  const name = `Моя тренировка: ${items.map(i => resolveDef(T.catalog, i.exId, i.varId).name.toLowerCase()).slice(0, 3).join(', ')}`.slice(0, 80);
  if (await writeActs([{ k: 'tpl-save', tplId: crypto.randomUUID(), name, items }])) showMessage(`Шаблон сохранён: «${name}». Изменения шаблона действуют на будущие занятия`);
  render();
}

// ===== Книги: действия =====
function bookErr(key, text) {
  S.errors[key] = text;
  render();
  return false;
}

async function addBook(form) {
  const title = form.title.value.trim();
  const pages = parseNum(form.pages.value);
  const start = form.start.value.trim() === '' ? 0 : parseNum(form.start.value);
  S.errors = {};
  if (!title) return bookErr('book-title', 'Напиши название книги');
  if (title.length > 200) return bookErr('book-title', 'Название — до 200 символов');
  if (!Number.isInteger(pages) || pages < 1 || pages > BOOK_MAX_PAGES) return bookErr('book-pages', 'Число страниц этого издания — целое, от 1');
  if (!Number.isInteger(start) || start < 0) return bookErr('book-start', 'Закладка — номер страницы от 0');
  if (start > pages) return bookErr('book-start', `Закладка не может быть больше числа страниц (${pages})`);
  const bookId = crypto.randomUUID();
  const p = { k: 'book-add', bookId, title, pages, start };
  const series = form.series.value.trim();
  const volume = form.volume.value.trim();
  if (series) p.series = series.slice(0, 200);
  if (volume) p.volume = volume.slice(0, 20);
  if (await writeActs([p, { k: 'book-select', bookId }])) {
    S.addBook = false;
    ['book:title', 'book:pages', 'book:start', 'book:series', 'book:volume'].forEach(k => S.inputs.delete(k));
    showMessage(`Книга добавлена: «${title}», закладка — с. ${start} из ${pages}`);
    closeFlow('today');
  }
  return true;
}

async function editBook(form, bookId) {
  const B = getState().books;
  const b = B.books.get(bookId);
  if (!b) return;
  const title = form.title.value.trim();
  const pages = parseNum(form.pages.value);
  S.errors = {};
  if (!title) return bookErr('edit-title', 'Название не может быть пустым');
  if (!Number.isInteger(pages) || pages < 1) return bookErr('edit-pages', 'Число страниц — целое, от 1');
  if (pages < b.maxPos) return bookErr('edit-pages', `В книге уже отмечена с. ${b.maxPos} — число страниц не может быть меньше`);
  const payloads = [];
  if (title !== b.title) payloads.push({ k: 'book-set', bookId, field: 'title', value: title.slice(0, 200) });
  if (pages !== b.pagesSet) payloads.push({ k: 'book-set', bookId, field: 'pages', value: pages });
  const series = form.series.value.trim().slice(0, 200);
  const volume = form.volume.value.trim().slice(0, 20);
  if (series !== b.series) payloads.push({ k: 'book-set', bookId, field: 'series', value: series });
  if (volume !== b.volume) payloads.push({ k: 'book-set', bookId, field: 'volume', value: volume });
  if (!payloads.length || await writeActs(payloads)) {
    S.editBook = null;
    showMessage('Книга сохранена');
  }
  render();
}

async function selectBook(bookId) {
  const B = getState().books;
  if (B.selected === bookId) return;
  await writeActs([{ k: 'book-select', bookId }]);
  render();
}

// Сохранить закладку. Меньше закладки — спросить: исправить прошлую запись или отметить перечитывание.
async function saveBookmark(bookId, opts = {}) {
  if (S.busy) return;
  absorbDisk();
  const B = getState().books;
  const b = B.books.get(bookId);
  if (!b) return;
  const key = `read:${bookId}`;
  const page = parseNum(inputVal(`${key}:page`));
  S.errors[key] = null;
  if (page === null) return bookErr(key, 'Введи номер страницы, на которой остановился');
  if (Number.isNaN(page) || page < 0) return bookErr(key, 'Номер страницы — целое число от 0');
  if (page > b.pages) return bookErr(key, `В этом издании ${b.pages} ${plural(b.pages, PAGE_FORMS)}. Проверь номер или измени число страниц книги`);
  const note = String(inputVal(`${key}:note`)).trim().slice(0, 2000);
  if (page === b.position && !opts.mode) {
    S.inputs.delete(`${key}:page`);
    showMessage(`Закладка уже на с. ${page} — вклад не изменился`);
    render();
    return;
  }
  if (page < b.position && !opts.mode) {
    S.readBack = { bookId, page };
    render();
    document.querySelector('[data-readback]')?.focus();
    return;
  }
  const readId = crypto.randomUUID();
  const p = { k: 'read', readId, bookId, to: page, mode: opts.mode ?? 'progress', day: todayKey() };
  if (p.mode === 'reread') {
    const from = parseNum(inputVal(`${key}:from`));
    if (!Number.isInteger(from) || from < 0 || from > page) return bookErr(`${key}:from`, `С какой страницы перечитывал — от 0 до ${page}`);
    p.from = from;
  }
  if (note) p.note = note;
  const before = getState();
  S.busy = true;
  const saved = await writeActs([p], { quiet: true });
  S.busy = false;
  if (!saved) { render(); return; }
  [`${key}:page`, `${key}:note`, `${key}:from`].forEach(k => S.inputs.delete(k));
  S.readBack = null;
  S.errors = {};
  const notes = celebrate(before, getState());
  if (notes.length) showMessage(notes.join(' · '));
  openFlow('read-sum', { readId });
}

// Исправить последнюю запись книги на новую страницу (вместо нового движения назад)
async function fixLastRead(bookId, page) {
  const b = getState().books.books.get(bookId);
  const last = b?.reads.filter(r => !r.del).slice(-1)[0];
  if (!last) return;
  if (page < last.before.max && last.mode === 'progress' && page < b.start) return bookErr(`read:${bookId}`, `Закладка не может быть меньше стартовой (с. ${b.start})`);
  if (await writeActs([{ k: 'read-fix', readId: last.id, to: page }], { quiet: true })) {
    S.readBack = null;
    S.inputs.delete(`read:${bookId}:page`);
    openFlow('read-sum', { readId: last.id });
    showMessage(`Запись исправлена: с. ${last.to} → ${page}. Вклад и вехи пересчитаны`);
  }
}

async function fixRead(readId, del) {
  const B = getState().books;
  const r = B.reads.get(readId);
  if (!r) return;
  const b = B.books.get(r.bookId);
  if (del) {
    if (!(await ask(`Отменить запись чтения «${b.title}» до с. ${r.to}? Вклад, неделя и вехи пересчитаются.`, { ok: 'Отменить запись', danger: true }))) return;
    if (await writeActs([{ k: 'read-fix', readId, del: true }])) {
      S.editRead = null;
      showMessage('Запись чтения отменена');
    }
    render();
    return;
  }
  const key = `fixread:${readId}`;
  const page = parseNum(inputVal(`${key}:page`));
  if (page === null || Number.isNaN(page) || page < 0) return bookErr(key, 'Номер страницы — целое число от 0');
  if (page > b.pages) return bookErr(key, `В этом издании ${b.pages} ${plural(b.pages, PAGE_FORMS)}`);
  const p = { k: 'read-fix', readId, to: page };
  if (r.mode === 'reread') {
    const from = parseNum(inputVal(`${key}:from`, String(r.from)));
    if (!Number.isInteger(from) || from > page) return bookErr(key, `Начало перечитывания — от 0 до ${page}`);
    p.from = from;
  }
  if (await writeActs([p])) {
    S.editRead = null;
    S.inputs.delete(`${key}:page`);
    delete S.errors[key];
    showMessage(`Исправлено: с. ${r.to} → ${page}. Вклад и вехи пересчитаны`);
  }
  render();
}

async function setBookArchived(bookId, archived) {
  if (await writeActs([{ k: 'book-set', bookId, field: 'archived', value: archived }])) {
    showMessage(archived ? 'Книга убрана с полки; история чтения сохранена' : 'Книга снова на полке');
  }
  render();
}

// ===== Подсказки =====
// У каждой подсказки — цель и действия «Продолжить», «Позже», «Отключить». Выбор хранится на устройстве по профилю.
// «Позже» — до следующего игрового дня. Выполненное условие убирает подсказку само.
function hintKey() { return `life-rpg-hints:${currentUser?.id ?? save.ownerId ?? 'local'}`; }
function hintState() {
  try { return JSON.parse(localStorage.getItem(hintKey())) || {}; } catch (e) { return {}; }
}
function setHintState(id, value) {
  const st = hintState();
  if (value === null) delete st[id];
  else st[id] = value;
  try { localStorage.setItem(hintKey(), JSON.stringify(st)); } catch (e) { /* не критично */ }
}

function hintCandidates(v) {
  const T = v.training;
  const B = v.books;
  const out = [];
  const workouts = T.done.length + T.legacy.length;
  // Первая книга и первая тренировка уже предложены «Сегодня»; подсказки их не дублируют
  // Создание первой цели предложено кнопкой «Сегодня» — подсказка его не дублирует
  if (workouts >= 3 && S.photos.loaded && !S.photos.list.length) out.push({ id: 'photo', text: 'Для личной фотохронологии можно добавить снимок. Он хранится только на этом устройстве.', go: 'Добавить фото', action: 'photos' });
  let lastExport = 0;
  try { lastExport = Number(localStorage.getItem(LAST_EXPORT_KEY)) || 0; } catch (e) { /* нет доступа */ }
  if (save.log.length > 20 && Date.now() - lastExport > 7 * DAY_MS) out.push({ id: 'backup', text: 'Давно не было экспорта. Файл копии пригодится, если браузер очистит данные.', go: 'Сделать экспорт', action: 'export' });
  return out;
}

function activeHint(v) {
  const st = hintState();
  const today = todayKey();
  return hintCandidates(v).find(h => !st[h.id]?.off && !(st[h.id]?.later && st[h.id].later >= today)) ?? null;
}

// ===== «Сегодня» =====
function lastWorkoutOf(T) {
  return [...T.done].sort((a, b) => b.finishTs - a.finishTs)[0] ?? null;
}

function workoutTitle(T, w) {
  return w.itemList.filter(it => it.active.length).map(it => it.def.name.toLowerCase()).slice(0, 3).join(', ');
}

// «Сегодня»: что можно сделать сейчас и что уже сделано. Часов, бюджета времени и обязательного минимума нет.
function renderNow(view) {
  const T = view.training;
  const B = view.books;
  const today = todayKey();
  const t = Date.now();
  const book = B.selected ? B.books.get(B.selected) : null;
  const openW = [...T.open].sort((a, b) => b.startTs - a.startTs);
  const lastW = lastWorkoutOf(T);
  const legacyLast = T.legacy[T.legacy.length - 1];
  const lastLegacy = !lastW && legacyLast ? { day: legacyLast.day, ref: Object.keys(WORKOUT_PROGRAMS)[0] } : null;
  const lastTs = lastActivityTs(save.log);
  const paused = lastTs > 0 && t - lastTs > GROWTH_RULES.pauseDays * DAY_MS;
  const hint = activeHint(view);
  const goals = [...view.questGoals.values()].filter(q => q.status === 'active' && !q.done);
  const stageGoal = goals.find(q => q.type === 'project' && q.nextStage);
  const picks = picksForDay(today);
  const wPicks = picks.filter(isWorkoutPick);
  todayDateShown = today; // смена игрового дня отслеживается по этому значению (app.js)
  document.getElementById('today-date').textContent = fmtDay(today, { weekday: 'long', day: 'numeric', month: 'long' });

  setHtml('now', html`
    ${paused ? html`
      <section class="now-card welcome" aria-label="Возвращение">
        <h3>С возвращением</h3>
        <p>Последняя запись — ${fmtDay(cDayKey(lastTs), { day: 'numeric', month: 'long' })}. Пропущенные дни не стали долгом: закладки, рекорды, цели и достижения на месте.</p>
        <div class="now-actions">
          ${book && !book.finished ? html`<button class="btn primary" data-a="focus-page" data-book="${book.id}">Продолжить «${book.title}» с с. ${book.position}</button>` : ''}
          ${lastW ? html`<button class="btn ${book ? '' : 'primary'}" data-a="wo-repeat" data-wo="${lastW.id}">Прошлый состав тренировки (${fmtDay(lastW.day)})</button>`
            : lastLegacy ? html`<button class="btn ${book ? '' : 'primary'}" data-a="wo-program" data-ref="${lastLegacy.ref}">Прошлый состав — программа (${fmtDay(lastLegacy.day)})</button>` : ''}
        </div>
      </section>` : ''}
    ${openW.map(w => html`
      <article class="now-card open-workout" aria-label="Незавершённое занятие">
        <h3>Незавершённое занятие</h3>
        <p>${fmtDay(w.day)}${w.day !== today ? ' — подходы засчитываются за день начала' : ''} · ${w.setCount} ${plural(w.setCount, PODHOD_FORMS)}${w.setCount ? ` · ${workoutTitle(T, w)}` : ''}</p>
        <div class="now-actions"><button class="btn primary" data-a="wo-open" data-wo="${w.id}">Продолжить</button></div>
      </article>`)}
    ${book ? renderBookCard(book) : ''}
    <section class="quick" aria-label="Начать сейчас">
      ${book ? '' : html`<button class="btn primary" data-a="book-add">Добавить книгу</button>`}
      ${openW.length ? '' : html`<button class="btn ${book ? 'primary' : ''}" data-a="wo-quick">${wPicks.length ? 'Начать тренировку из плана' : 'Начать тренировку'}</button>`}
      ${!openW.length && lastW ? html`<button class="btn" data-a="wo-repeat" data-wo="${lastW.id}">Повторить ${fmtDay(lastW.day)}</button>` : ''}
      ${stageGoal ? html`<button class="btn" data-a="stage-done" data-project="${stageGoal.projectId}" data-stage="${stageGoal.nextStage.id}">Этап готов: ${stageGoal.nextStage.name}</button>` : ''}
      ${view.questGoals.size ? '' : html`<button class="btn" data-a="goal-new">Создать свою цель</button>`}
      ${B.list.length ? html`<button class="btn small" data-a="shelf">Книжная полка</button>` : ''}
    </section>`);

  // План: только выбранные игроком пункты; пустой план ничего не блокирует
  const draft = activeDraft();
  const rules = getPlan().rules;
  setHtml('today', html`
    ${picks.length ? picks.map(p => renderPlanCard(p, view, { draft, today, rules })) : html`<p class="muted">План пуст — можно делать что угодно и без него.</p>`}`);
  setHtml('plan-add', S.planAdd ? renderPlanAdd(view, picks) : html`<button class="btn small" data-a="plan-add">+ Добавить в план</button>`);

  const d = view.days.get(today);
  const lines = dayLines(d, B);
  const wk = cWeekKey(today);
  setHtml('now-after', html`
    <section class="for-me" aria-labelledby="for-me-title">
      <h3 id="for-me-title">Сегодня для себя${d?.dev ? html`<span class="dev-mark">день развития ✓</span>` : ''}</h3>
      ${lines.length ? html`<ul>${lines.map(l => html`<li>${lineLink(l)}</li>`)}</ul>` : html`<p class="muted">Пока нет записей.</p>`}
      <div class="week-days" aria-label="Неделя">
        ${Array.from({ length: 7 }, (_, i) => {
          const day = cAddDays(wk, i);
          const dd = view.days.get(day);
          return html`<button class="${dd?.dev ? 'dev' : ''} ${day === today ? 'today' : ''} ${day > today ? 'future' : ''}" data-a="day" data-day="${day}" ${day > today ? 'disabled' : ''}
            aria-label="${fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}: ${dd?.dev ? 'день развития' : 'нет развивающих записей'}">
            <span>${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'][i]}</span><span class="wd-mark">${dd?.dev ? '✓' : '·'}</span></button>`;
        })}
      </div>
    </section>
    ${hint ? html`
      <aside class="hint" aria-label="Подсказка">
        <p>${hint.text}</p>
        <div class="now-actions">
          <button class="btn primary small" data-a="hint-go" data-hint="${hint.id}" data-target="${hint.action}">${hint.go}</button>
          <button class="btn small" data-a="hint-later" data-hint="${hint.id}">Позже</button>
          <button class="btn small" data-a="hint-off" data-hint="${hint.id}">Отключить</button>
        </div>
      </aside>` : ''}`);
}

function lineLink(l) {
  if (l.kind === 'read') return html`<button class="link" data-a="read-sum" data-read="${l.id}">${l.text}</button>`;
  if (l.kind === 'wo') return html`<button class="link" data-a="wo-sum" data-wo="${l.id}">${l.text}</button>`;
  return html`${l.text}${l.sub ? html` <small class="muted">· ${l.sub}</small>` : ''}`;
}

function renderPlanCard(p, view, ctx) {
  const q = p.ref.kind === 'quest' ? QUESTS.find(x => x.id === p.ref.questId) : null;
  if (q?.program) return renderWorkoutPickCard(p, q, ctx);
  if (p.ref.kind === 'quest' || p.ref.kind === 'stage') return renderPickCard(p, ctx);
  const st = pickState(p, view, ctx.today);
  const color = p.ref.kind === 'book' ? '#4a78b0' : p.ref.kind === 'workout' ? '#b33a2a' : 'var(--gold)';
  let action = '';
  if (p.ref.kind === 'workout') {
    action = st.done ? html`<button class="btn small" data-a="wo-sum" data-wo="${st.wo.id}">Итог</button>`
      : st.open ? html`<button class="btn small primary" data-a="wo-open" data-wo="${st.open.id}">Продолжить</button>`
      : html`<button class="btn small primary" data-a="wo-pick" data-pick="${p.pickId}">Начать</button>`;
  } else if (p.ref.kind === 'book') {
    action = st.done && st.readId ? html`<button class="btn small" data-a="read-sum" data-read="${st.readId}">Итог</button>`
      : html`<button class="btn small primary" data-a="book-go" data-book="${p.ref.bookId}">Читать</button>`;
  } else if (p.ref.kind === 'goal') {
    action = html`<button class="btn small primary" data-a="goal-go" data-goal="${p.ref.goalId}">Продолжить</button>`;
  }
  return html`
    <article class="plan-card ${st.done ? 'done' : ''}" style="--c: ${color}" data-pick-card="${p.pickId}">
      <span class="plan-main"><span class="plan-title">${st.done ? '✓ ' : ''}${pickLabel(p, view)}</span><span class="plan-state">${st.text}</span></span>
      <span class="now-actions">
        ${action}
        ${st.done ? '' : html`<button class="btn small" data-a="pick-tomorrow" data-pick="${p.pickId}">На завтра</button>`}
        ${st.done || st.open ? '' : html`<button class="btn small" data-a="pick-remove" data-pick="${p.pickId}">Убрать</button>`}
      </span>
    </article>`;
}

function renderPlanAdd(view, picks) {
  const have = new Set(picks.map(p => refKey(p.ref)));
  const books = view.books.list.filter(b => !b.archived && !b.finished);
  const goals = [...view.questGoals.values()].filter(q => q.status === 'active' && !q.done);
  const stages = goals.filter(q => q.type === 'project' && q.nextStage);
  const tpl = PLAN_TEMPLATES.map(id => QUESTS.find(q => q.id === id)).filter(Boolean);
  const item = (ref, label) => have.has(refKey(ref)) ? '' : html`<button class="btn small" data-a="plan-item" data-ref='${JSON.stringify(ref)}'>${label}</button>`;
  return html`
    <div class="add-list" role="group" aria-label="Добавить в план">
      ${item({ kind: 'workout', slot: 'new' }, 'Тренировка')}
      ${books.map(b => item({ kind: 'book', bookId: b.id }, `Чтение: «${b.title}»`))}
      ${goals.map(q => item({ kind: 'goal', goalId: q.id }, `Цель: ${q.name}`))}
      ${stages.map(q => item({ kind: 'stage', projectId: q.projectId, stageId: q.nextStage.id }, `Этап: ${q.nextStage.name} · ${q.project.name}`))}
      <details class="info" data-details="plan-tpl" ${detailsAttr('plan-tpl')}><summary>Разовые действия</summary>
        ${tpl.map(q => item({ kind: 'quest', questId: q.id }, q.name))}
      </details>
      <button class="btn small" data-a="plan-add-close">Закрыть</button>
    </div>`;
}

// День недели: факты и намерения. Невыполненное намерение остаётся в истории без штрафа.
function renderDayFlow(view, day) {
  const d = view.days.get(day);
  const lines = dayLines(d, view.books);
  const picks = picksForDay(day);
  return html`
    <header class="flow-head"><h2>${fmtDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      ${d?.dev ? html`<p><span class="dev-mark">день развития ✓</span></p>` : html`<p class="muted">День развития не засчитан — нет чтения, тренировки или завершённого этапа.</p>`}</header>
    <h3>Сделано</h3>
    ${lines.length ? html`<ul class="sum-lines">${lines.map(l => html`<li>${lineLink(l)}</li>`)}</ul>` : html`<p class="muted">Пока нет записей.</p>`}
    <h3>План</h3>
    ${picks.length ? html`<ul class="sum-lines">${picks.map(p => {
      const st = pickState(p, view, day);
      return html`<li>${st.done ? '✓' : '○'} ${pickLabel(p, view)}${st.done ? '' : html` <small class="muted">— намерение не выполнено, без штрафа</small>`}</li>`;
    })}</ul>` : html`<p class="muted">Пунктов плана не было.</p>`}`;
}

function renderBookCard(b) {
  const key = `read:${b.id}`;
  const pct = fmtPct(b.position, b.pages);
  const back = S.readBack?.bookId === b.id ? S.readBack : null;
  const B = getState().books;
  const others = B.list.filter(x => !x.archived && !x.finished && x.id !== b.id);
  return html`
    <article class="now-card book" aria-label="Книга">
      <header class="book-head">
        <h3>${b.title}${b.volume ? html` <span class="muted">· т. ${b.volume}</span>` : ''}</h3>
        <button class="btn small" data-a="shelf">${others.length ? `Другая книга (${others.length})` : 'Полка'}</button>
      </header>
      <p class="book-pos"><b>с. ${b.position}</b> из ${b.pages} · ${pct}${b.finished ? ' · прочитана ✓' : ` · осталось ${b.left}`}</p>
      <div class="bar book-bar" role="progressbar" aria-label="Прочитано" aria-valuemin="0" aria-valuemax="${b.pages}" aria-valuenow="${b.position}">
        <div class="bar-fill" style="width: ${Math.min(100, b.position / b.pages * 100)}%"></div>
        ${b.next ? html`<span class="bar-mark" style="left: ${b.next.page / b.pages * 100}%" aria-hidden="true"></span>` : ''}
      </div>
      ${b.next && !b.finished ? html`<p class="next-ms">Ближайшая веха: ${b.next.pct === 100 ? 'конец тома' : `${b.next.pct}% тома`} — с. ${b.next.page}, ещё ${b.next.page - b.maxPos} ${plural(b.next.page - b.maxPos, PAGE_FORMS)}</p>` : ''}
      ${b.finished ? html`<p class="next-ms">Книга прочитана${b.finishedRead ? ` ${fmtDay(b.finishedRead.day)}` : ''}. Выбери следующую на полке.</p>` : html`
      <form class="read-form" data-form="read" data-book="${b.id}" novalidate>
        ${numField(`${key}:page`, { label: 'Остановился на странице', placeholder: String(b.position), id: `page-${b.id}` })}
        <button type="submit" class="btn primary big" ${S.busy ? 'disabled' : ''}>Сохранить закладку</button>
        ${errLine(key)}
        <details class="info" data-details="note-${b.id}" ${detailsAttr(`note-${b.id}`)}>
          <summary>Мысль или применение — по желанию</summary>
          <label class="sr-only" for="note-${b.id}">Заметка</label>
          <textarea id="note-${b.id}" data-fkey="${key}:note" rows="3" maxlength="2000" placeholder="Что запомнилось или что попробую применить">${inputVal(`${key}:note`)}</textarea>
        </details>
      </form>
      ${back ? html`
        <div class="readback" data-readback tabindex="-1" role="group" aria-label="Страница меньше закладки">
          <p>Страница ${back.page} меньше закладки (с. ${b.position}). Что произошло?</p>
          <div class="now-actions">
            <button class="btn primary" data-a="read-as-fix" data-book="${b.id}">Ошибка в прошлой записи — исправить на ${back.page}</button>
          </div>
          <form class="reread-form" data-form="reread" data-book="${b.id}" novalidate>
            ${numField(`${key}:from`, { label: 'Перечитывал — начиная со страницы', placeholder: '' })}
            ${errLine(`${key}:from`)}
            <button type="submit" class="btn">Записать перечитывание по с. ${back.page}</button>
            <p class="muted">Перечитывание — отдельная практика: пройденная часть книги не увеличится.</p>
          </form>
          <button class="btn small" data-a="read-back-cancel">Отмена</button>
        </div>` : ''}`}
    </article>`;
}

// ===== Поток: занятие, итог, полка =====
function renderFlow(view) {
  const box = document.getElementById('flow');
  if (!box) return;
  if (ui.screen !== 'flow' || !ui.flow) {
    if (box.innerHTML) setHtml('flow', html``);
    return;
  }
  const f = ui.flow;
  let content;
  if (f.kind === 'workout') content = renderWorkoutFlow(view, f.woId);
  else if (f.kind === 'wo-sum') content = renderWorkoutSummary(view, f.woId);
  else if (f.kind === 'read-sum') content = renderReadSummary(view, f.readId);
  else if (f.kind === 'shelf') content = renderShelf(view);
  else if (f.kind === 'book') content = renderBookDetail(view, f.bookId);
  else if (f.kind === 'day') content = renderDayFlow(view, f.day);
  else content = html`<p>Раздел не найден.</p>`;
  setHtml('flow', html`
    <nav class="flow-nav"><button class="btn small" data-a="flow-back">← ${f.back === 'hero' ? 'К герою' : 'На «Сегодня»'}</button></nav>
    ${content}`);
}

function renderWorkoutFlow(view, woId) {
  const T = view.training;
  const w = T.map.get(woId);
  if (!w) return html`<p>Занятие не найдено. Возможно, оно отменено.</p>`;
  const today = todayKey();
  const fixMode = w.status !== 'open';
  const items = w.itemList.filter(it => !it.removed);
  return html`
    <header class="flow-head">
      <h2>${fixMode ? 'Исправление занятия' : 'Занятие'} · ${fmtDay(w.day, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
      <p class="muted">${w.setCount} ${plural(w.setCount, PODHOD_FORMS)} · каждый подтверждённый подход сохраняется на устройстве сразу${currentUser ? ' и уходит в облако при связи' : ''}</p>
      ${w.day !== today && !fixMode ? html`<p class="note">Занятие начато ${fmtDay(w.day)}: подходы засчитываются за этот день. Итог будет один.</p>` : ''}
      ${fixMode ? html`<p class="note">Исправления пересчитывают итог, рекорды и неделю. Новые подходы в завершённое занятие не добавляются.</p>` : ''}
    </header>
    ${items.length ? items.map((it, i) => renderWorkoutItem(T, w, it, i, items.length, fixMode)) : html`<p class="muted">Добавь первое упражнение — состав можно менять по ходу.</p>`}
    ${fixMode ? '' : html`
      <section class="picker ${S.picker ? 'open' : ''}">
        <button class="btn ${items.length ? '' : 'primary'} big" data-a="picker" aria-expanded="${S.picker ? 'true' : 'false'}">+ Добавить упражнение</button>
        ${S.picker ? renderPicker(T) : ''}
      </section>`}
    <div class="flow-footer">
      ${fixMode
        ? html`<button class="btn primary big" data-a="wo-sum" data-wo="${w.id}">Готово — к итогу</button>`
        : html`<button class="btn primary big" data-a="wo-finish" ${S.busy ? 'disabled' : ''}>${w.setCount ? `Завершить занятие · ${w.setCount} ${plural(w.setCount, PODHOD_FORMS)}` : 'Закрыть без записи'}</button>`}
    </div>`;
}

function renderPicker(T) {
  const custom = [...T.catalog.values()].filter(ex => ex.custom);
  const all = [...EXERCISES.map(ex => T.catalog.get(ex.id)), ...custom];
  return html`
    <div class="picker-list">
      ${all.map(ex => html`
        <div class="picker-ex">
          <span class="picker-name">${ex.name}</span>
          <span class="picker-vars">${ex.variants.map(v => html`<button class="chip-btn" data-a="wo-add" data-ex="${ex.id}" data-var="${v.id}">${ex.variants.length > 1 ? v.name : 'Добавить'}<small>${unitLabel(resolveDef(T.catalog, ex.id, v.id))}</small></button>`)}</span>
        </div>`)}
      ${S.custom ? html`
        <form class="custom-form" data-form="custom" novalidate>
          <label>Название <input name="name" maxlength="80" required autocomplete="off" placeholder="Например: Выпады назад"></label>
          ${errLine('custom')}
          <label>Как измерять
            <select name="measure">
              <option value="reps">Повторы</option>
              <option value="time">Секунды</option>
              <option value="load">Вес одной гантели и повторы</option>
            </select></label>
          <label>Стороны
            <select name="sides">
              <option value="none">Обе стороны вместе или симметрично</option>
              <option value="each">Одно число — выполнено каждой стороной</option>
              <option value="lr">Левая и правая записываются отдельно</option>
            </select></label>
          <button type="submit" class="btn primary">Добавить своё упражнение</button>
        </form>` : html`<button class="btn" data-a="custom">Своё упражнение…</button>`}
    </div>`;
}

function renderWorkoutItem(T, w, it, i, count, fixMode) {
  const def = it.def;
  const prefix = `wo:${w.id}:${it.id}`;
  const kgNow = def.measure === 'load' ? (it.active[it.active.length - 1]?.val.kg ?? lastKg(T, def)) : undefined;
  const s = itemSeries(T, def, kgNow);
  const past = s ? s.sessions.filter(x => x.woId !== w.id) : [];
  const prev = past[past.length - 1] ?? null;
  const best = past.length ? past.reduce((a, b) => (b.best > a.best ? b : a)) : null;
  const { hint, source } = setHint(T, w, it);
  const n = it.active.length + 1;
  const ex = T.catalog.get(it.exId);
  const canChangeVariant = !it.setList.length && ex && ex.variants.length > 1 && !fixMode;
  const target = it.target;
  const nextMs = s?.outlook?.next;
  return html`
    <article class="wo-item ${it.skipped ? 'skipped' : ''}" data-item-card="${it.id}">
      <header class="wo-item-head">
        <h3>${def.name}</h3>
        ${fixMode ? '' : html`<span class="wo-item-ctl">
          <button class="icon-btn" data-a="item" data-op="up" data-item="${it.id}" ${i === 0 ? 'disabled' : ''} aria-label="Выше: ${def.name}">↑</button>
          <button class="icon-btn" data-a="item" data-op="down" data-item="${it.id}" ${i === count - 1 ? 'disabled' : ''} aria-label="Ниже: ${def.name}">↓</button>
        </span>`}
      </header>
      ${canChangeVariant ? html`
        <label class="variant">Вариант
          <select data-a="variant" data-item="${it.id}">
            ${ex.variants.map(v => html`<option value="${v.id}" ${v.id === it.varId ? 'selected' : ''}>${v.name}</option>`)}
          </select></label>` : html`<p class="variant-text">${def.varName}</p>`}
      <p class="unit-line">Единица: <b>${unitLabel(def)}</b>${it.sets ? ` · план: ${it.sets} ${plural(it.sets, PODHOD_FORMS)}` : ''}</p>
      ${def.unknown ? html`<p class="note">Упражнение не найдено в каталоге — записи сохраняются без сравнения.</p>` : ''}
      <div class="history">
        ${prev ? html`<p>Прошлый раз (${fmtDay(prev.day)}): <b>${patternText(prev.sets, def.measure)}</b>${def.measure === 'load' && prev.kg !== undefined ? ` × ${fmtNum(prev.kg)} кг` : ''} · ${amountText(prev.total, def)} ${inSets(prev.n)}</p>`
          : html`<p>${def.measure === 'load' && kgNow !== undefined && T.series.size && [...T.series.values()].some(x => x.def.exId === def.exId && x.def.varId === def.varId) ? 'С этим весом записей ещё нет — начнётся отдельный ряд сравнения.' : 'Записей пока нет — первая станет исходной точкой.'}</p>`}
        ${best && past.length > 1 ? html`<p>Лучший подход: <b>${def.measure === 'time' ? fmtSec(best.best) : best.best}</b> (${fmtDay(best.day)})</p>` : ''}
        ${S.editTarget === it.id ? html`
          <form class="target-form" data-form="target" data-item="${it.id}" novalidate>
            <label>Ориентир (по желанию), по подходам
              <input data-fkey="target:${it.id}" value="${inputVal(`target:${it.id}`, target ? target.join(' ') : '')}" inputmode="numeric" placeholder="8 8 8"></label>
            ${errLine(`target:${it.id}`)}
            <button class="btn small primary" type="submit">Сохранить ориентир</button>
            <button class="btn small" type="button" data-a="target-cancel">Отмена</button>
          </form>`
          : !fixMode ? html`<p>Ориентир: ${target ? html`<b>${patternText(target, def.measure)}</b>` : 'не задан'} <button class="link" data-a="target-edit" data-item="${it.id}">${target ? 'изменить' : 'задать'}</button>
            ${target && s?.outlook?.kind === 'steady' ? html`<small class="muted">по медиане ${s.outlook.window} последних занятий; вес не повышается сам</small>` : target && s?.outlook?.kind === 'little' ? html`<small class="muted">как в прошлый раз — можно повторить или задать свой</small>` : ''}</p>` : ''}
        ${nextMs && !fixMode ? html`<p class="next-ms">Ближайшая веха: ${milestoneText({ kind: 'nxm', ...nextMs }, def, s.kg)}</p>` : ''}
      </div>
      ${it.setList.length ? html`
        <ol class="sets">
          ${it.setList.filter(x => !x.del).map((st, k) => S.editSet === st.id ? html`
            <li class="set editing">
              <form data-form="setfix" data-set="${st.id}" novalidate>
                <span class="set-n">${k + 1}</span>
                ${setFieldsHtml(`fix:${st.id}`, def, st.val, true)}
                ${errLine(`fix:${st.id}`)}
                <div class="now-actions">
                  <button class="btn small primary" type="submit">Сохранить исправление</button>
                  <button class="btn small danger" type="button" data-a="set-del" data-set="${st.id}">Убрать подход</button>
                  <button class="btn small" type="button" data-a="set-cancel">Отмена</button>
                </div>
              </form>
            </li>` : html`
            <li class="set ${it.removed ? 'removed' : ''}">
              <span class="set-n">${k + 1}</span><span class="set-val">${fmtSetVal(st.val, def)}</span>${st.fixed ? html`<small class="muted">исправлено</small>` : ''}
              <button class="link" data-a="set-edit" data-set="${st.id}" aria-label="Исправить подход ${k + 1}">исправить</button>
            </li>`)}
        </ol>` : ''}
      ${!fixMode && !it.skipped ? html`
        <form class="set-form" data-form="set" data-item="${it.id}" novalidate>
          <p class="set-label">Подход ${n}${source ? html` <small class="muted">подсказка: ${source} — станет записью только после нажатия</small>` : ''}</p>
          ${setFieldsHtml(prefix, def, hint, false)}
          ${errLine(prefix)}
          <button type="submit" class="btn primary big" data-set-btn="${prefix}" ${S.busy ? 'disabled' : ''}>${setButtonLabel(prefix, def, hint, n)}</button>
        </form>` : ''}
      ${!fixMode ? html`
        <div class="item-actions">
          ${it.skipped ? html`<span class="muted">Пропущено — записей нет</span><button class="btn small" data-a="item" data-op="unskip" data-item="${it.id}">Вернуть</button>`
            : !it.active.length ? html`<button class="btn small" data-a="item" data-op="skip" data-item="${it.id}">Пропустить</button>` : ''}
          <button class="btn small" data-a="item" data-op="remove" data-item="${it.id}">Убрать${it.active.length ? ` (с ${it.active.length} ${plural(it.active.length, PODHOD_FORMS)})` : ''}</button>
        </div>` : ''}
    </article>`;
}

// Поля подхода по единице: повторы/секунды, раздельные стороны, вес одной гантели
function setFieldsHtml(prefix, def, hint, asValue) {
  const unit = def.measure === 'time' ? 'с' : 'повт.';
  const field = (f, label, decimal = false, u = unit) => numField(`${prefix}:${f}`, {
    label, decimal, unit: u,
    value: asValue && !S.inputs.has(`${prefix}:${f}`) ? (hint?.[f] !== undefined ? String(hint[f]).replace('.', ',') : '') : undefined,
    placeholder: !asValue && hint?.[f] !== undefined ? String(hint[f]).replace('.', ',') : '',
  });
  const main = def.sides === 'lr'
    ? html`${field('l', 'Левая')}${field('r', 'Правая')}`
    : field(MEASURES[def.measure].field, def.measure === 'time' ? 'Время' : def.sides === 'each' ? `Повторы ${def.eachLabel}` : 'Повторы');
  return html`<div class="set-fields">${main}${def.measure === 'load' ? field('kg', 'Вес одной гантели', true, 'кг') : ''}</div>`;
}

function renderWorkoutSummary(view, woId) {
  const T = view.training;
  const sum = workoutSummary(T, woId, { goalWorkouts: view.goals['workouts-week'], today: todayKey() });
  if (!sum) return html`<p>Занятие не найдено.</p>`;
  const w = sum.w;
  const missing = w.legacy ? [] : w.itemList.filter(it => !it.removed && !it.active.length);
  const unsynced = !w.legacy && save.log.some(e => e.type === 'act' && e.payload?.woId === w.id && !e.synced);
  return html`
    <section class="summary" aria-labelledby="sum-main">
      <p class="eyebrow">Итог занятия · ${fmtDay(w.day, { weekday: 'long', day: 'numeric', month: 'long' })}${w.auto ? ' · сохранено по подтверждённым подходам' : ''}${w.legacy ? ' · старая программа' : ''}</p>
      ${sum.main ? html`
        <h2 id="sum-main" class="sum-main ${sum.main.kind}">${sum.main.text}</h2>
        ${sum.main.sub ? html`<p class="sum-sub">${sum.main.sub}</p>` : ''}` : html`<h2 id="sum-main">Занятие без подходов</h2>`}
      ${renderNewFeats(view, { wo: w.id })}
      ${w.legacy ? '' : [...view.questGoals.values()].filter(q => q.type === 'skill' && !q.done && q.status !== 'archived' && w.itemList.some(it => it.exId === q.exId && it.varId === q.varId && it.active.length))
        .map(q => html`<p class="goal-line">Цель «${q.name}»: ${q.progress}</p>`)}
      <p class="sum-week">${sum.week.goal ?? sum.week.text}</p>
      ${sum.week.goal ? html`<p class="muted">${sum.week.text}</p>` : ''}
      <ul class="sum-ex">
        ${sum.exercises.map(x => html`
          <li>
            <b>${x.name}</b> <span class="muted">· ${x.varName}</span>
            <div class="sum-pattern">${x.pattern} <span class="muted">· ${x.total}</span></div>
            <small class="muted">Единица: ${x.unit}${x.prev ? ` · прошлое сопоставимое: ${x.prev.pattern} (${fmtDay(x.prev.day)})` : ''}${x.comparable ? '' : ' · без сравнения'}</small>
          </li>`)}
      </ul>
      ${missing.length ? html`<p class="note">Без записей (в итог не входят): ${missing.map(it => it.def.name.toLowerCase()).join(', ')}.</p>` : ''}
      ${sum.others.length ? html`
        <details class="info" data-details="sum-more-${w.id}" ${detailsAttr(`sum-more-${w.id}`)}>
          <summary>Ещё изменения (${sum.others.length})</summary>
          <ul>${sum.others.map(e => html`<li>${e.text}${e.sub ? html` <span class="muted">— ${e.sub}</span>` : ''}</li>`)}</ul>
        </details>` : ''}
      ${unsynced && currentUser ? html`<p class="muted">Сохранено на устройстве · ожидает отправки в облако</p>` : ''}
      <div class="now-actions">
        <button class="btn primary" data-a="flow-back">Готово</button>
        <button class="btn" data-a="go-branch" data-branch="g-body">Ветка «Физическая форма»</button>
        ${w.legacy ? '' : html`<button class="btn" data-a="wo-fix" data-wo="${w.id}">Исправить ввод</button>`}
        ${w.legacy ? '' : html`<button class="btn" data-a="tpl-save" data-wo="${w.id}">Сохранить состав как шаблон</button>`}
      </div>
    </section>`;
}

// Вехи и цели, которые открыл именно этот факт (основание достижения — эта тренировка или запись)
function renderNewFeats(view, src) {
  const key = src.wo ? 'wo' : 'read';
  const id = src.wo ?? src.read;
  const feats = view.feats.filter(f => f.unlocked && f.source?.[key] === id);
  const goals = [...view.questGoals.values()].filter(q => q.done && q.source?.[key] === id);
  if (!feats.length && !goals.length) return '';
  return html`<div class="new-feats">${goals.map(q => html`<p>🎯 Цель выполнена: <b>${q.name}</b>${q.note ? ` · ${q.note}` : ''}</p>`)}${feats.map(f => html`<p>🏆 Новое достижение: <b>${f.name}</b> — ${f.desc}</p>`)}</div>`;
}

function renderReadSummary(view, readId) {
  const B = view.books;
  const sum = readSummary(B, readId);
  if (!sum) return html`<p>Запись не найдена.</p>`;
  const r = sum.read;
  const b = sum.book;
  const key = `fixread:${readId}`;
  return html`
    <section class="summary" aria-labelledby="sum-main">
      <p class="eyebrow">Итог чтения · «${b.title}» · ${fmtDay(r.day, { weekday: 'long', day: 'numeric', month: 'long' })}${r.fixed && !r.del ? ' · исправлено' : ''}</p>
      <h2 id="sum-main" class="sum-main ${sum.main.kind}">${sum.main.text}</h2>
      ${sum.sub ? html`<p class="sum-sub">${sum.sub}</p>` : ''}
      ${r.del ? '' : renderNewFeats(view, { read: readId })}
      ${r.del ? '' : html`<ul class="sum-lines">${sum.lines.map(l => html`<li>${l}</li>`)}</ul>`}
      ${r.del ? '' : [...view.questGoals.values()].filter(q => q.type === 'read' && q.bookId === r.bookId && q.status !== 'archived' && !q.done).map(q => html`<p class="goal-line">Цель «${q.name}»: ${q.progress}</p>`)}
      ${sum.others.length ? html`<ul class="sum-lines">${sum.others.map(e => html`<li>${e.text}</li>`)}</ul>` : ''}
      ${r.note ? html`<p class="quote">«${r.note}»</p>` : ''}
      ${S.editRead === readId ? html`
        <form class="read-form" data-form="readfix" data-read="${readId}" novalidate>
          ${r.mode === 'reread' ? numField(`${key}:from`, { label: 'Перечитывал с', value: inputVal(`${key}:from`, String(r.from)) }) : ''}
          ${numField(`${key}:page`, { label: r.mode === 'reread' ? 'по страницу' : 'Правильная страница', value: inputVal(`${key}:page`, String(r.to)) })}
          ${errLine(key)}
          <div class="now-actions">
            <button class="btn primary" type="submit">Сохранить исправление</button>
            <button class="btn" type="button" data-a="read-edit-cancel">Отмена</button>
          </div>
        </form>` : ''}
      <div class="now-actions">
        <button class="btn primary" data-a="flow-back">Готово</button>
        <button class="btn" data-a="go-branch" data-branch="g-mind">Ветка «Интеллект»</button>
        ${r.del ? '' : html`<button class="btn" data-a="read-edit" data-read="${readId}">Исправить ввод</button>
        <button class="btn danger" data-a="read-del" data-read="${readId}">Отменить запись</button>`}
      </div>
    </section>`;
}

function renderShelf(view) {
  const B = view.books;
  const reading = B.list.filter(b => !b.archived && !b.finished).sort((a, b) => b.lastTs - a.lastTs);
  const done = B.list.filter(b => !b.archived && b.finished);
  const archived = B.list.filter(b => b.archived);
  const row = b => html`
    <li class="shelf-row ${b.id === B.selected ? 'selected' : ''}">
      <button class="link shelf-title" data-a="book-open" data-book="${b.id}">${b.title}${b.volume ? ` · т. ${b.volume}` : ''}${b.series ? html` <small class="muted">(${b.series})</small>` : ''}</button>
      <span class="muted">с. ${b.position} из ${b.pages} · ${fmtPct(b.position, b.pages)}</span>
      ${!b.archived && !b.finished ? (b.id === B.selected ? html`<span class="tag">выбрана</span>` : html`<button class="btn small" data-a="book-select" data-book="${b.id}">Читаю её</button>`) : ''}
    </li>`;
  return html`
    <header class="flow-head"><h2>Книжная полка</h2>
      <p class="muted">Каждое издание — отдельная книга, даже при одинаковом названии.</p></header>
    ${S.addBook || !B.list.length ? renderBookForm() : html`<button class="btn primary big" data-a="book-add">+ Добавить книгу</button>`}
    <h3>Читаю (${reading.length})</h3>
    ${reading.length ? html`<ul class="shelf">${reading.map(row)}</ul>` : html`<p class="muted">Нет текущих книг.</p>`}
    ${done.length ? html`<h3>Прочитано (${done.length})</h3><ul class="shelf">${done.map(row)}</ul>` : ''}
    ${archived.length ? html`<details class="info" data-details="shelf-archive" ${detailsAttr('shelf-archive')}><summary>Убраны с полки (${archived.length})</summary><ul class="shelf">${archived.map(row)}</ul></details>` : ''}`;
}

function renderBookForm() {
  const v = k => inputVal(`book:${k}`);
  return html`
    <form class="book-form" data-form="book-add" novalidate>
      <h3>Новая книга</h3>
      <label>Название <input name="title" data-fkey="book:title" maxlength="200" required autocomplete="off" value="${v('title')}"></label>
      ${errLine('book-title')}
      <label>Страниц в этом издании <input name="pages" data-fkey="book:pages" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="${v('pages')}"></label>
      ${errLine('book-pages')}
      <label>Закладка сейчас — страница <input name="start" data-fkey="book:start" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="${v('start')}"></label>
      <small class="muted">Уже прочитанное до учёта не считается вкладом приложения: история начнётся с этой страницы.</small>
      ${errLine('book-start')}
      <details class="info" data-details="book-more" ${detailsAttr('book-more')}><summary>Серия и том — по желанию</summary>
        <label>Серия <input name="series" data-fkey="book:series" maxlength="200" autocomplete="off" value="${v('series')}"></label>
        <label>Том <input name="volume" data-fkey="book:volume" maxlength="20" autocomplete="off" value="${v('volume')}"></label>
      </details>
      <div class="now-actions"><button class="btn primary" type="submit">Добавить книгу</button>
        ${getState().books.list.length ? html`<button class="btn" type="button" data-a="book-add-cancel">Отмена</button>` : ''}</div>
    </form>`;
}

function renderBookDetail(view, bookId) {
  const B = view.books;
  const b = B.books.get(bookId);
  if (!b) return html`<p>Книга не найдена.</p>`;
  const live = b.reads.filter(r => !r.del);
  return html`
    <header class="flow-head"><h2>${b.title}</h2>
      <p class="muted">${b.series ? `${b.series} · ` : ''}${b.volume ? `том ${b.volume} · ` : ''}${b.pages} ${plural(b.pages, PAGE_FORMS)} в издании</p></header>
    <p class="book-pos"><b>с. ${b.position}</b> из ${b.pages} · ${fmtPct(b.position, b.pages)}${b.finished ? ' · прочитана ✓' : ''}</p>
    <ul class="sum-lines">
      <li>Старт учёта: с. ${b.start}${b.start ? ` (${fmtPct(b.start, b.pages)})` : ''}${b.preStart.length ? ` — до начала учёта уже пройдено ${b.preStart.join(', ')}%` : ''}</li>
      <li>Вклад приложения: ${b.appPages} ${plural(b.appPages, PAGE_FORMS)} (уникальные страницы после старта)</li>
      ${b.next && !b.finished ? html`<li>Следующая веха: ${b.next.pct === 100 ? 'конец тома' : `${b.next.pct}%`} — с. ${b.next.page}</li>` : ''}
    </ul>
    <h3>Вехи</h3>
    ${b.milestones.length ? html`<ul class="ms-list">${b.milestones.map(m => html`<li>${m.kind === 'first' ? 'Первая запись' : m.pct === 100 ? 'Книга прочитана' : `${m.pct}% тома (с. ${m.page})`} · ${fmtDay(m.day)} <button class="link" data-a="read-sum" data-read="${m.readId}">запись</button></li>`)}</ul>` : html`<p class="muted">Вех пока нет — первая появится с первой записью.</p>`}
    <h3>Записи чтения</h3>
    ${live.length ? html`<ol class="reads">${[...live].reverse().map(r => html`<li>${fmtDay(r.day)} · ${r.mode === 'reread' ? `перечитано с. ${r.from}–${r.to}` : `до с. ${r.to}`} · +${r.unique}${r.reread ? `, перечитано ${r.reread}` : ''}${r.fixed ? ' · исправлено' : ''} <button class="link" data-a="read-sum" data-read="${r.id}">открыть</button>${r.note ? html`<p class="quote">«${r.note}»</p>` : ''}</li>`)}</ol>` : html`<p class="muted">Записей пока нет.</p>`}
    ${S.editBook === bookId ? html`
      <form class="book-form" data-form="book-edit" data-book="${bookId}" novalidate>
        <label>Название <input name="title" maxlength="200" value="${b.title}"></label>${errLine('edit-title')}
        <label>Страниц в издании <input name="pages" inputmode="numeric" value="${b.pagesSet}"></label>${errLine('edit-pages')}
        <label>Серия <input name="series" maxlength="200" value="${b.series}"></label>
        <label>Том <input name="volume" maxlength="20" value="${b.volume}"></label>
        <div class="now-actions"><button class="btn primary" type="submit">Сохранить</button><button class="btn" type="button" data-a="book-edit-cancel">Отмена</button></div>
      </form>` : html`
      <div class="now-actions">
        ${!b.archived && !b.finished && B.selected !== b.id ? html`<button class="btn primary" data-a="book-select" data-book="${b.id}">Читаю её</button>` : ''}
        <button class="btn" data-a="book-edit" data-book="${b.id}">Изменить</button>
        <button class="btn" data-a="book-archive" data-book="${b.id}" data-value="${b.archived ? '0' : '1'}">${b.archived ? 'Вернуть на полку' : 'Убрать с полки'}</button>
      </div>`}`;
}

// Карточка плана для квеста с программой: свободное занятие с составом программы, связанное с карточкой
function renderWorkoutPickCard(pick, quest, ctx) {
  const T = getState().training;
  const linked = T.list.filter(w => w.pickId === pick.pickId && w.status !== 'discarded' && w.status !== 'empty');
  const done = linked.find(w => w.status === 'done');
  const open = linked.find(w => w.status === 'open');
  const stat = STATS.find(x => x.id === quest.stat);
  return html`
    <article class="today-card ${done ? 'done' : open ? 'active' : 'ready'}" style="--c: ${stat.color}" data-pick-card="${pick.pickId}" tabindex="-1">
      <header class="today-card-head">${iconImg(stat.icon)}<h3>${WORKOUT_PROGRAMS[quest.program]?.name ?? quest.name}</h3></header>
      ${done ? html`<p class="today-done" role="status">✓ Сделано: ${workoutSummary(T, done.id)?.main?.text ?? ''}</p>` : ''}
      <div class="today-actions">
        ${done ? html`<button class="today-btn" data-a="wo-sum" data-wo="${done.id}">Итог</button>`
          : open ? html`<button class="today-btn primary" data-a="wo-open" data-wo="${open.id}">Продолжить занятие</button>`
          : html`<button class="today-btn primary" data-a="wo-program" data-ref="${quest.program}" data-pick="${pick.pickId}">Начать по программе</button>`}
      </div>
      ${done ? '' : html`<button class="link-btn pick-remove" data-pick-action="remove" data-pick-id="${pick.pickId}">Убрать из плана</button>`}
    </article>`;
}

// ===== «Квесты»: долгие цели =====
// Первый экран — активные цели с измеримым результатом и следующим шагом. Ни одна цель не создаётся сама.
S.goalForm = null;     // { type, exId, varId } — открытая форма новой цели
S.goalEdit = null;     // questId в режиме изменения

function renderQuestBoard(view) {
  const all = [...view.questGoals.values()].sort((a, b) => a.created - b.created);
  const active = all.filter(q => q.status === 'active' && !q.done);
  const done = all.filter(q => q.done && q.status !== 'archived');
  const paused = all.filter(q => q.status === 'paused' && !q.done);
  const archived = all.filter(q => q.status === 'archived');
  setHtml('quest-board', html`
    ${S.goalForm ? renderGoalForm(view) : html`<button class="btn primary big" data-a="goal-new">+ Новая цель</button>`}
    <h3 class="sec-title">Активные цели</h3>
    ${active.length ? active.map(q => renderGoalCard(q, view)) : html`<p class="muted">Активных целей нет. Цель — то, что ты выбираешь сам: дочитать том, выйти на результат в упражнении, пройти этапы проекта.</p>`}
    ${done.length ? html`<h3 class="sec-title">Выполненные</h3>${done.map(q => renderGoalCard(q, view))}` : ''}
    ${paused.length ? html`<details class="info" data-details="goals-paused" ${detailsAttr('goals-paused')}><summary>На паузе (${paused.length})</summary>${paused.map(q => renderGoalCard(q, view))}</details>` : ''}
    ${archived.length ? html`<details class="info" data-details="goals-archived" ${detailsAttr('goals-archived')}><summary>Архив целей (${archived.length})</summary>${archived.map(q => renderGoalCard(q, view))}</details>` : ''}`);

  // Разовые действия — добровольные шаблоны плана. Повторяющиеся силовые и чтение — через тренировку и полку.
  const today = todayKey();
  const picked = new Set(picksForDay(today).filter(p => p.ref.kind === 'quest').map(p => p.ref.questId));
  setHtml('quests', html`
    <p class="explain">Разовые развивающие действия: их можно поставить в план или отметить сразу. Тренировки и чтение — через «Начать тренировку» и книжную полку.</p>
    <div class="now-actions"><button class="btn small" data-a="wo-quick">Тренировка</button><button class="btn small" data-a="shelf">Книжная полка</button></div>
    ${PLAN_TEMPLATES.map(id => QUESTS.find(q => q.id === id)).filter(Boolean).map(q => html`
      <div class="template-row">
        <span class="t-name">${q.name}</span>
        <button class="btn small" data-pick-quest="${q.id}" ${picked.has(q.id) ? 'disabled' : ''}>${picked.has(q.id) ? 'В плане' : 'В план'}</button>
        <button class="btn small" data-quest="${q.id}" ${questLeft(q) > 0 ? '' : 'disabled'}>${questLeft(q) > 0 ? 'Сделано' : 'Отмечено'}</button>
      </div>`)}`);
  renderProjects();
}

function renderGoalCard(q, view) {
  const today = todayKey();
  const inPlan = picksForDay(today).some(p => p.ref.kind === 'goal' && p.ref.goalId === q.id);
  const editing = S.goalEdit === q.id;
  const statusText = q.status === 'paused' ? ' · на паузе' : q.status === 'archived' ? ' · в архиве' : '';
  return html`
    <article class="goal-card ${q.type} ${q.done ? 'done' : ''}" id="goal-${q.id}">
      <span class="goal-type">${QUEST_TYPES[q.type]}${statusText}${q.done ? ` · выполнено ${fmtDay(q.doneDay)}` : ''}</span>
      <h3>${q.done ? '✓ ' : ''}${q.name}</h3>
      ${q.condition ? html`<p class="muted">Условие: ${q.condition}</p>` : ''}
      <p class="goal-progress">${q.progress}</p>
      <div class="bar" aria-hidden="true"><div class="bar-fill" style="width: ${Math.round(Math.min(1, q.ratio ?? 0) * 100)}%"></div></div>
      ${q.type === 'read' && q.book ? html`<p class="muted">До начала цели прочитано до с. ${Math.max(q.startPage, q.book.start)} · за период цели: +${q.during} ${plural(q.during, PAGE_FORMS)}</p>` : ''}
      ${q.next && q.status === 'active' ? html`<p class="goal-next">Следующий шаг: <b>${q.next}</b></p>` : ''}
      ${q.type === 'project' && q.project ? html`
        <ol class="goal-stages">${q.project.list.map(st => html`<li class="${st.done ? 'done' : ''}">${st.done ? '✓ ' : ''}${st.name}
          ${q.status === 'active' ? html`<button class="link" data-a="stage-toggle" data-project="${q.projectId}" data-stage="${st.id}">${st.done ? 'вернуть' : 'готово'}</button>` : ''}</li>`)}</ol>` : ''}
      ${q.note ? html`<p class="muted">Как хочу отметить результат: ${q.note}</p>` : ''}
      ${q.done && q.source?.wo ? html`<button class="link" data-a="wo-sum" data-wo="${q.source.wo}">Тренировка, которой выполнено</button>` : ''}
      ${q.done && q.source?.read ? html`<button class="link" data-a="read-sum" data-read="${q.source.read}">Запись чтения, которой выполнено</button>` : ''}
      ${editing ? renderGoalEdit(q) : html`
        <div class="now-actions">
          ${q.status === 'active' && !q.done ? html`<button class="btn primary small" data-a="goal-go" data-goal="${q.id}">Продолжить</button>
            <button class="btn small" data-a="goal-plan" data-goal="${q.id}" ${inPlan ? 'disabled' : ''}>${inPlan ? 'В плане' : 'В план на сегодня'}</button>` : ''}
          <button class="btn small" data-a="goal-edit" data-goal="${q.id}">Изменить</button>
          ${q.status === 'active' && !q.done ? html`<button class="btn small" data-a="goal-status" data-goal="${q.id}" data-value="paused">Пауза</button>` : ''}
          ${q.status === 'paused' ? html`<button class="btn small" data-a="goal-status" data-goal="${q.id}" data-value="active">Возобновить</button>` : ''}
          ${q.status === 'archived' ? html`<button class="btn small" data-a="goal-status" data-goal="${q.id}" data-value="active">Вернуть из архива</button>`
            : html`<button class="btn small" data-a="goal-status" data-goal="${q.id}" data-value="archived">В архив</button>`}
        </div>`}
    </article>`;
}

function renderGoalEdit(q) {
  return html`
    <form class="goal-form" data-form="goal-edit" data-goal="${q.id}" novalidate>
      <label>Название <input name="name" maxlength="120" value="${q.name}"></label>
      ${q.type === 'read' ? html`<label>До страницы (пусто — до конца книги) <input name="target" inputmode="numeric" value="${q.target ?? ''}"></label>` : ''}
      ${q.type === 'skill' ? html`<label>Подходов <input name="n" inputmode="numeric" value="${q.n}"></label><label>Не меньше <input name="m" inputmode="numeric" value="${q.m}"></label>` : ''}
      <label>Как хочу отметить результат — по желанию <input name="note" maxlength="300" value="${q.note}"></label>
      ${errLine('goal-edit')}
      <div class="now-actions"><button class="btn primary small" type="submit">Сохранить</button><button class="btn small" type="button" data-a="goal-edit-cancel">Отмена</button></div>
    </form>`;
}

function renderGoalForm(view) {
  const f = S.goalForm;
  const T = view.training;
  const B = view.books;
  const v = k => inputVal(`goal:${k}`);
  let body = '';
  if (f.type === 'read') {
    const books = B.list.filter(b => !b.archived && !b.finished);
    const bookId = f.bookId ?? B.selected ?? books[0]?.id;
    const b = B.books.get(bookId);
    body = books.length ? html`
      <label>Издание <select name="book" data-goalf="bookId">${books.map(x => html`<option value="${x.id}" ${x.id === bookId ? 'selected' : ''}>${x.title}${x.volume ? ` · т. ${x.volume}` : ''} (с. ${x.position} из ${x.pages})</option>`)}</select></label>
      <label>До какой страницы — последняя страница книги или граница романа внутри тома
        <input name="target" inputmode="numeric" pattern="[0-9]*" data-fkey="goal:target" value="${v('target')}" placeholder="${b ? `до конца — ${b.pages}` : ''}"></label>
      ${b ? html`<p class="muted">Уже прочитано: до с. ${b.maxPos}. В цели это будет видно отдельно от страниц за её период.</p>` : ''}`
      : html`<p class="muted">Сначала добавь книгу. <button class="link" data-a="book-add">Добавить книгу</button></p>`;
  } else if (f.type === 'skill') {
    const exs = [...T.catalog.values()];
    const ex = T.catalog.get(f.exId) ?? exs[0];
    const varId = ex.variants.some(x => x.id === f.varId) ? f.varId : ex.variants[0].id;
    const def = resolveDef(T.catalog, ex.id, varId);
    body = html`
      <label>Упражнение <select name="ex" data-goalf="exId">${exs.map(x => html`<option value="${x.id}" ${x.id === ex.id ? 'selected' : ''}>${x.name}</option>`)}</select></label>
      <label>Вариант <select name="var" data-goalf="varId">${ex.variants.map(x => html`<option value="${x.id}" ${x.id === varId ? 'selected' : ''}>${x.name}</option>`)}</select></label>
      <p class="muted">Единица: ${unitLabel(def)}</p>
      ${def.measure === 'load' ? html`<label>Вес одной гантели, кг <input name="kg" inputmode="decimal" data-fkey="goal:kg" value="${v('kg') || (lastKg(T, def) !== undefined ? String(lastKg(T, def)).replace('.', ',') : '')}"></label>` : ''}
      <label>Подходов в одной тренировке <input name="n" inputmode="numeric" pattern="[0-9]*" data-fkey="goal:n" value="${v('n') || '3'}"></label>
      <label>Каждый не меньше (${def.measure === 'time' ? 'секунд' : 'повторов'}) <input name="m" inputmode="numeric" pattern="[0-9]*" data-fkey="goal:m" value="${v('m') || '8'}"></label>
      <p class="muted">Засчитывается одна завершённая тренировка, где все подходы выполнены. Подходы из разных дней не складываются.</p>`;
  } else {
    const free = [...view.projects.values()].filter(pr => !pr.archived && ![...view.questGoals.values()].some(q => q.projectId === pr.id));
    body = html`
      <label>Название <input name="pname" maxlength="120" data-fkey="goal:pname" value="${v('pname')}" placeholder="Например: Провести ваншот"></label>
      <label>Этапы по порядку — по одному в строке
        <textarea name="stages" rows="4" data-fkey="goal:stages" placeholder="Выбрать приключение&#10;Подготовить персонажей&#10;Провести игру">${v('stages')}</textarea></label>
      ${free.length ? html`<label>…или взять существующую задачу <select name="existing"><option value="">— новая —</option>${free.map(pr => html`<option value="${pr.id}">${pr.name} (${pr.list.length} ${plural(pr.list.length, ['этап', 'этапа', 'этапов'])})</option>`)}</select></label>` : ''}`;
  }
  return html`
    <form class="goal-form" data-form="goal-new" novalidate>
      <h3>Новая цель</h3>
      <div class="type-tabs" role="group" aria-label="Тип цели">
        ${Object.entries(QUEST_TYPES).map(([k, name]) => html`<button type="button" class="btn small" data-a="goal-type" data-type="${k}" aria-pressed="${f.type === k ? 'true' : 'false'}">${name}</button>`)}
      </div>
      ${body}
      ${f.type !== 'project' ? html`<label>Название — по желанию <input name="name" maxlength="120" data-fkey="goal:name" value="${v('name')}"></label>` : ''}
      <label>Как хочу отметить результат — по желанию <input name="note" maxlength="300" data-fkey="goal:note" value="${v('note')}"></label>
      ${S.goalWarn ? html`<div class="warn" role="alert"><p>${S.goalWarn.text}</p>${S.goalWarn.suggest ? html`<button type="button" class="btn small primary" data-a="goal-suggest">Взять ${S.goalWarn.suggest.label}</button>` : ''}</div>` : ''}
      ${errLine('goal')}
      <div class="now-actions"><button class="btn primary" type="submit">Создать цель</button><button class="btn" type="button" data-a="goal-cancel">Отмена</button></div>
    </form>`;
}

function goalFormReset() {
  S.goalForm = null;
  S.goalWarn = null;
  delete S.errors.goal;
  for (const k of [...S.inputs.keys()]) if (k.startsWith('goal:')) S.inputs.delete(k);
}

async function createGoal(form) {
  const v = getState();
  const f = S.goalForm;
  const T = v.training;
  const note = form.note.value.trim().slice(0, 300);
  const custom = (form.elements.namedItem('name')?.value ?? '').trim().slice(0, 120); // form.name — атрибут формы, не поле
  delete S.errors.goal;
  S.goalWarn = null;
  const err = (t) => { S.errors.goal = t; render(); };
  const questId = crypto.randomUUID();
  const base = { k: 'quest-add', questId, ...(note ? { note } : {}) };
  if (f.type === 'read') {
    const b = v.books.books.get(form.book?.value);
    if (!b) return err('Выбери книгу');
    const raw = form.target.value.trim();
    const target = raw === '' ? undefined : parseNum(raw);
    if (target !== undefined && (!Number.isInteger(target) || target < 1)) return err('Страница — целое число от 1');
    if (target !== undefined && target > b.pages) return err(`В этом издании ${b.pages} ${plural(b.pages, PAGE_FORMS)}`);
    const goalPage = target ?? b.pages;
    if (b.maxPos >= goalPage) {
      S.goalWarn = { text: `Уже достигнуто: закладка на с. ${b.maxPos}. Выбери границу дальше — например, конец книги (с. ${b.pages}).` };
      render();
      return;
    }
    const name = custom || (target ? `«${b.title}» до с. ${target}` : `Дочитать «${b.title}»`);
    if (await writeActs([{ ...base, type: 'read', name, bookId: b.id, ...(target ? { target } : {}), startPage: b.maxPos }])) {
      goalFormReset();
      showMessage(`Цель создана: ${name}`);
    }
  } else if (f.type === 'skill') {
    const ex = T.catalog.get(form.ex.value);
    const varId = form.var.value;
    const def = resolveDef(T.catalog, ex.id, varId);
    const n = parseNum(form.n.value);
    const m = parseNum(form.m.value);
    let kg;
    if (def.measure === 'load') {
      kg = parseNum(form.kg.value, { decimal: true });
      if (!Number.isFinite(kg) || kg < 0 || kg > 500) return err('Укажи вес одной гантели (0–500 кг) — другая нагрузка учитывается отдельно');
    }
    if (!Number.isInteger(n) || n < 1 || n > 20) return err('Подходов — от 1 до 20');
    if (!Number.isInteger(m) || m < 1) return err('Минимум в подходе — целое число от 1');
    const prev = skillAlreadyDone(T, ex.id, varId, kg, n, m);
    if (prev) {
      const step = MEASURES[def.measure].step;
      S.goalWarn = { text: `Уже достигнуто ${fmtDay(prev.day)}: ${patternText(prev.sets, def.measure)}. Эта веха есть в истории — выбери цель выше.`,
        suggest: { label: `${n} × ${m + step}`, n, m: m + step } };
      render();
      return;
    }
    const name = custom || `${cap(setsWord(n))} ${poWord(m, def.measure)} — ${def.name.toLowerCase()}`;
    if (await writeActs([{ ...base, type: 'skill', name, exId: ex.id, varId, n, m, ...(kg !== undefined ? { kg } : {}) }])) {
      goalFormReset();
      showMessage(`Цель создана: ${name}`);
    }
  } else {
    let projectId = form.existing?.value || '';
    let name;
    if (projectId) {
      name = v.projects.get(projectId)?.name;
    } else {
      name = form.pname.value.trim();
      const stages = form.stages.value.split('\n').map(x => x.trim()).filter(Boolean);
      if (!name) return err('Напиши название проекта');
      if (!stages.length) return err('Добавь хотя бы один этап');
      const payload = newProjectPayload(name, stages);
      projectId = payload.projectId;
      if (!(await writePlanEvent(payload))) return;
    }
    if (await writeActs([{ ...base, type: 'project', name: name.slice(0, 120), projectId }])) {
      goalFormReset();
      showMessage(`Цель создана: ${name}`);
    }
  }
  render();
}

async function goalGo(goalId) {
  const v = getState();
  const q = v.questGoals.get(goalId);
  if (!q) return;
  if (q.type === 'read') {
    await selectBook(q.bookId);
    closeFlow('today');
    document.getElementById(`page-${q.bookId}`)?.focus();
  } else if (q.type === 'skill') {
    const def = resolveDef(v.training.catalog, q.exId, q.varId);
    startWorkout({ src: 'free', items: [newItem(q.exId, q.varId, { sets: q.n, target: Array(q.n).fill(q.m) })] });
    if (def.measure === 'load' && q.kg !== undefined) showMessage(`Вес цели: ${fmtNum(q.kg)} кг — другой вес учитывается отдельно`);
  } else if (q.nextStage) {
    ui.screen = 'quests';
    saveUi();
    applyUi();
    render();
    document.getElementById(`goal-${q.id}`)?.scrollIntoView({ block: 'start' });
  }
}

async function goalStatus(goalId, value) {
  const q = getState().questGoals.get(goalId);
  if (!q) return;
  if (value === 'archived' && !(await ask(`Перенести цель «${q.name}» в архив? Предложения по ней исчезнут, фактические занятия и история останутся.`, { ok: 'В архив' }))) return;
  if (await writeActs([{ k: 'quest-set', questId: goalId, field: 'status', value }])) {
    showMessage(value === 'paused' ? 'Цель на паузе' : value === 'archived' ? 'Цель в архиве' : 'Цель снова активна');
  }
  render();
}

async function editGoal(form, goalId) {
  const q = getState().questGoals.get(goalId);
  if (!q) return;
  const payloads = [];
  const name = (form.elements.namedItem('name')?.value ?? '').trim();
  if (!name) { S.errors['goal-edit'] = 'Название не может быть пустым'; render(); return; }
  if (name !== q.name) payloads.push({ field: 'name', value: name.slice(0, 120) });
  const note = form.note.value.trim().slice(0, 300);
  if (note !== q.note) payloads.push({ field: 'note', value: note });
  if (q.type === 'read') {
    const raw = form.target.value.trim();
    const t = raw === '' ? null : parseNum(raw);
    if (t !== null && (!Number.isInteger(t) || t < 1 || (q.book && t > q.book.pages))) { S.errors['goal-edit'] = `Страница — от 1 до ${q.book?.pages}`; render(); return; }
    if (t !== q.target) payloads.push({ field: 'target', value: t });
  }
  if (q.type === 'skill') {
    const n = parseNum(form.n.value);
    const m = parseNum(form.m.value);
    if (!Number.isInteger(n) || n < 1 || n > 20 || !Number.isInteger(m) || m < 1) { S.errors['goal-edit'] = 'Подходов 1–20, минимум — от 1'; render(); return; }
    if (n !== q.n) payloads.push({ field: 'n', value: n });
    if (m !== q.m) payloads.push({ field: 'm', value: m });
  }
  delete S.errors['goal-edit'];
  if (!payloads.length || await writeActs(payloads.map(x => ({ k: 'quest-set', questId: goalId, ...x })))) {
    S.goalEdit = null;
    showMessage('Цель сохранена; прогресс пересчитан по фактам');
  }
  render();
}

// Завершение этапа вручную — из плана, карточки цели или быстрого входа. Один этап — один факт.
async function stageToggle(projectId, stageId, done) {
  const before = getState();
  const st = before.projects.get(projectId)?.stages.get(stageId);
  if (!st || st.done === done) return;
  if (await writePlanEvent({ op: 'stage-done', projectId, stageId, done }, done ? `Этап готов: ${st.name}` : `Этап снова в работе: ${st.name}`)) {
    const notes = celebrate(before, getState());
    if (notes.length) showMessage([done ? `Этап готов: ${st.name}` : 'Этап снова в работе', ...notes].join(' · '));
  }
}

// ===== «Герой»: развитие =====
function branchOpen(id) { return ui.open[id] === true; }
function branch(id, title, summary, body) {
  return html`
    <section class="branch" id="${id}">
      <h3 class="branch-title"><button class="branch-head" data-a="branch" data-id="${id}" aria-expanded="${branchOpen(id) ? 'true' : 'false'}" aria-controls="${id}-body">
        <span class="fold-arrow" aria-hidden="true"></span><span class="branch-name">${title}</span><span class="branch-sum">${summary}</span></button></h3>
      <div class="branch-body" id="${id}-body" ${branchOpen(id) ? '' : 'hidden'}>${body}</div>
    </section>`;
}

function renderGrowth(view) {
  const T = view.training;
  const B = view.books;
  const today = todayKey();
  const wk = weekGrid(cWeekKey(today), T, B, today);
  const allWorkouts = [...T.byDay.values()].reduce((t, l) => t + l.length, 0);
  const lastW = [...T.byDay.keys()].sort().pop();
  const pagesAll = B.list.reduce((t, b) => t + b.appPages, 0);
  const legacyReading = view.quests.filter(e => LEGACY_READING_QUESTS.includes(e.questId)).length;
  const daysPassed = Math.min(7, Math.round((new Date(today + 'T12:00:00') - new Date(cWeekKey(today) + 'T12:00:00')) / DAY_MS) + 1);
  const devWeek = Array.from({ length: daysPassed }, (_, i) => view.days.get(cAddDays(cWeekKey(today), i))?.dev).filter(Boolean).length;
  // Регулярность — автоматически по фактическим занятиям: последние 4 недели и текущий месяц
  const from28 = cAddDays(today, -27);
  const w28 = [...T.byDay].filter(([d]) => d >= from28).reduce((t, [, l]) => t + l.length, 0);
  const wMonth = [...T.byDay].filter(([d]) => d.slice(0, 7) === today.slice(0, 7)).reduce((t, [, l]) => t + l.length, 0);
  const r28 = [...B.byDay.keys()].filter(d => d >= from28).length;

  // Ряды по упражнениям
  const byEx = new Map();
  for (const s of T.series.values()) {
    if (!byEx.has(s.def.exId)) byEx.set(s.def.exId, []);
    byEx.get(s.def.exId).push(s);
  }
  const unmatchedByEx = new Map();
  for (const x of T.unmatched) unmatchedByEx.set(x.def.exId, (unmatchedByEx.get(x.def.exId) ?? 0) + 1);

  const weeks = [];
  for (let i = 7; i >= 0; i--) {
    const k = cAddDays(cWeekKey(today), -7 * i);
    weeks.push(weekGrid(k, T, B, today));
  }
  const maxW = Math.max(1, ...weeks.map(w => w.workouts));
  const maxP = Math.max(1, ...weeks.map(w => w.pages));
  const bars = (key, max, unitForms) => html`
    <ol class="week-bars" aria-label="По неделям">
      ${weeks.map(w => {
        const has = key === 'workouts' ? w.days.some(d => d.workouts !== null) : w.days.some(d => d.pages !== null);
        const val = w[key];
        return html`<li class="${has ? '' : 'gap'}" title="Неделя с ${fmtDay(w.weekKey)}: ${has ? `${val} ${plural(val, unitForms)}` : 'нет записей'}">
          <span class="wb-bar" style="height: ${has ? Math.max(4, val / max * 64) : 6}px"></span>
          <span class="wb-val">${has ? val : '—'}</span><span class="wb-day">${w.weekKey.slice(8)}.${w.weekKey.slice(5, 7)}</span></li>`;
      })}
    </ol>`;

  const bodyBranch = html`
    <p class="explain">Единица — реальные подходы, повторы, секунды и килограммы по каждому упражнению и варианту. Период — неделя с понедельника 04:00 и всё время. Источник — подтверждённые подходы занятий${T.legacy.length ? ' и отметки старой программы' : ''}. Разные единицы не складываются в общий показатель «силы».</p>
    <p>Тренировок за неделю: <b>${wk.workouts}</b>${view.goals['workouts-week'] ? ` · ${goalText(wk.workouts, view.goals['workouts-week'])}` : ''} · за всё время: <b>${allWorkouts}</b>${lastW ? ` · последняя ${fmtDay(lastW)}` : ''}</p>
    <p>Регулярность: за 4 недели — <b>${w28}</b> ${plural(w28, WORKOUT)}${w28 ? ` (в среднем ${fmtNum(w28 / 4)} в неделю)` : ''} · в этом месяце — ${wMonth}</p>
    ${bars('workouts', maxW, WORKOUT)}
    ${byEx.size ? [...byEx].map(([exId, list]) => {
      const ex = T.catalog.get(exId);
      return html`
        <details class="ex-branch" data-details="ex-${exId}" ${detailsAttr(`ex-${exId}`)}>
          <summary><b>${ex?.name ?? exId}</b> <span class="muted">· рядов: ${list.length}</span></summary>
          ${list.map(s => {
            const last = s.sessions[s.sessions.length - 1];
            const o = s.outlook;
            const weekTotal = s.sessions.filter(x => cWeekKey(x.day) === cWeekKey(today)).reduce((t, x) => t + x.total, 0);
            const allTotal = s.sessions.reduce((t, x) => t + x.total, 0);
            return html`
              <div class="series">
                <p class="series-name">${s.def.varName}${s.def.measure === 'load' && s.kg !== undefined ? ` · ${fmtNum(s.kg)} кг` : ''} <small class="muted">· ${unitLabel(s.def)}</small></p>
                <p>Последнее: <b>${patternText(last.sets, s.def.measure)}</b> (${fmtDay(last.day)})${last.legacy ? ' · старая программа' : ''} <button class="link" data-a="wo-sum" data-wo="${last.woId}">занятие</button></p>
                <p>Лучший подход: <b>${s.def.measure === 'time' ? fmtSec(s.bestSet.best) : s.bestSet.best}</b> (${fmtDay(s.bestSet.day)}) · больше всего за занятие: ${amountText(s.bestTotal.total, s.def)} ${inSets(s.bestTotal.n)}</p>
                <p>За неделю: ${weekTotal ? amountText(weekTotal, s.def) : 'нет записей'} · за всё время: ${amountText(allTotal, s.def)} · занятий: ${s.sessions.length}</p>
                ${o?.next ? html`<p class="next-ms">Следующая веха: ${milestoneText({ kind: 'nxm', ...o.next }, s.def, s.kg)} — все ${o.next.n} ${plural(o.next.n, PODHOD_FORMS)} не меньше ${s.def.measure === 'time' ? fmtSec(o.next.m) : o.next.m}</p>` : ''}
                <ul class="ms-list">${[...s.milestones].reverse().map(m => html`<li>${m.kind === 'first' ? `Исходная точка: ${patternText(m.sets, s.def.measure)}` : `Впервые ${milestoneText(m, s.def, s.kg)}`} · ${fmtDay(m.day)} <button class="link" data-a="wo-sum" data-wo="${m.woId}">занятие</button></li>`)}</ul>
              </div>`;
          })}
          ${unmatchedByEx.get(exId) ? html`<p class="muted">Записей без сравнения (вариант, вес или стороны не указаны): ${unmatchedByEx.get(exId)}</p>` : ''}
        </details>`;
    }) : html`<p class="muted">Упражнений пока нет — они появятся после первого занятия.</p>`}
    ${[...unmatchedByEx].filter(([id]) => !byEx.has(id)).map(([id, n]) => html`<p class="muted">${T.catalog.get(id)?.name ?? id}: записей без сравнения — ${n}</p>`)}
    ${renderPhotos(view)}`;

  const mindBranch = html`
    <p class="explain">Страницы показывают прогресс чтения, а не «процент интеллекта». Вклад — уникальные страницы после стартовой закладки; перечитывание — отдельная практика. Период — неделя с понедельника 04:00 и всё время.</p>
    <p>Страниц за неделю: <b>${wk.pages}</b>${wk.reread ? `, перечитано ${wk.reread}` : ''} · дней с чтением: ${wk.readingDays}${view.goals['reading-days-week'] ? ` из ${view.goals['reading-days-week']}` : ''} · за всё время в приложении: <b>${pagesAll}</b></p>
    <p>Регулярность: дней с чтением за 4 недели — <b>${r28}</b></p>
    ${bars('pages', maxP, PAGE_FORMS)}
    ${B.list.length ? html`<ul class="book-list">${B.list.map(b => html`
      <li>
        <button class="link" data-a="book-open-hero" data-book="${b.id}"><b>${b.title}</b>${b.volume ? ` · т. ${b.volume}` : ''}</button>
        <div class="bar book-bar small"><div class="bar-fill" style="width: ${Math.min(100, b.position / b.pages * 100)}%"></div></div>
        <small class="muted">с. ${b.position} из ${b.pages} · ${fmtPct(b.position, b.pages)} · вклад ${b.appPages} · вех: ${b.milestones.length}${b.finished ? ' · прочитана' : b.next ? ` · следующая: ${b.next.pct}% (с. ${b.next.page})` : ''}${b.archived ? ' · убрана с полки' : ''}</small>
        ${b.notes.length ? html`<details class="info" data-details="notes-${b.id}" ${detailsAttr(`notes-${b.id}`)}><summary>Выводы и мысли (${b.notes.length})</summary><ul>${b.notes.map(r => html`<li>${fmtDay(r.day)}: ${r.note}</li>`)}</ul></details>` : ''}
      </li>`)}</ul>` : html`<p class="muted">Книг пока нет. <button class="link" data-a="book-add">Добавить книгу</button></p>`}
    ${legacyReading ? html`<p class="muted">Сеансы чтения до учёта страниц (старые квесты): ${legacyReading} — остаются фактами чтения без привязки к книгам.</p>` : ''}`;

  const grid = html`
    <table class="week-grid">
      <caption>Неделя с ${fmtDay(wk.weekKey)} · «—» — нет записей, 0 — записано ноль</caption>
      <thead><tr><th></th>${wk.days.map((d, i) => html`<th>${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'][i]}</th>`)}</tr></thead>
      <tbody>
        <tr><th>Тренировки</th>${wk.days.map(d => html`<td class="${d.workouts === null ? 'gap' : ''}">${d.future ? '' : d.workouts ?? '—'}</td>`)}</tr>
        <tr><th>Страницы</th>${wk.days.map(d => html`<td class="${d.pages === null ? 'gap' : ''}">${d.future ? '' : d.pages ?? '—'}</td>`)}</tr>
        <tr><th>Развитие</th>${wk.days.map(d => html`<td>${d.future ? '' : view.days.get(d.day)?.dev ? '✓' : '·'}</td>`)}</tr>
      </tbody>
    </table>`;

  setHtml('growth', html`
    <p class="dev-line">Дней развития на этой неделе: <b>${devWeek}</b> из ${daysPassed} · чтение, тренировка или завершённый этап</p>
    <div class="directions">
      <button class="dir-card body" data-a="branch" data-id="g-body"><span class="dir-name">Физическая форма</span><span class="dir-val">${wk.workouts}</span><span class="dir-unit">${plural(wk.workouts, WORKOUT)} за неделю</span></button>
      <button class="dir-card mind" data-a="branch" data-id="g-mind"><span class="dir-name">Интеллект · чтение</span><span class="dir-val">${wk.pages}</span><span class="dir-unit">${plural(wk.pages, PAGE_FORMS)} за неделю</span></button>
    </div>
    ${grid}
    ${branch('g-body', 'Физическая форма', `${byEx.size} ${plural(byEx.size, ['упражнение', 'упражнения', 'упражнений'])}`, bodyBranch)}
    ${branch('g-mind', 'Интеллект › Чтение', `${B.list.length} ${plural(B.list.length, ['книга', 'книги', 'книг'])}`, mindBranch)}
    ${branch('h-feats', 'Достижения', `${view.feats.filter(f => f.unlocked).length} из ${view.feats.length}`, renderFeats(view))}
    ${branch('h-archive', 'Архив', 'золото, покупки, отдых', renderArchive(view))}
    ${branch('g-hints', 'Подсказки и уведомления', 'только в игре', html`
      <p>Подсказки показываются только в открытой игре, на экране «Сегодня»: по одной, с действиями «Продолжить», «Позже» (до следующего игрового дня) и «Отключить». Фоновых уведомлений при закрытой вкладке нет — для них нужен отдельный канал доставки.</p>
      <button class="btn small" data-a="hints-reset">Вернуть отключённые и отложенные подсказки</button>`)}`);
}

function renderFeats(view) {
  const srcLink = f => f.source?.wo ? html`<button class="link" data-a="wo-sum" data-wo="${f.source.wo}">к результату</button>`
    : f.source?.read ? html`<button class="link" data-a="read-sum" data-read="${f.source.read}">к результату</button>`
    : f.source?.day ? html`<button class="link" data-a="day" data-day="${f.source.day}">к дню</button>`
    : f.source?.quest ? html`<button class="link" data-a="goal-show" data-goal="${f.source.quest}">к цели</button>` : '';
  const old = view.achievements.filter(a => a.claimed || a.unlocked);
  return html`
    <p class="explain">Открываются сами по фактам чтения, тренировок и проектов. Дата — день факта; исправление факта пересчитывает достижение. Золота за них нет.</p>
    ${view.feats.map(f => html`
      <div class="feat ${f.unlocked ? '' : 'locked'}">
        ${iconImg(f.unlocked ? ASSETS.trophy : ASSETS.lock, 'feat-icon')}
        <div><b>${f.name}</b><br><small>${f.desc}</small><br>
          <small class="muted">${f.unlocked ? html`Открыто ${fmtDay(f.day)} · ${srcLink(f)}` : `Пока нет${f.target > 1 ? ` · ${f.cur} из ${f.target}` : ''}`}</small></div>
      </div>`)}
    ${old.length ? html`
      <details class="info" data-details="feats-old" ${detailsAttr('feats-old')}><summary>Исторические ачивки (до квестов-целей): ${old.length}</summary>
        <ul>${old.map(a => html`<li>${a.icon} ${a.name}${a.claimed ? ` — получено +${a.claimGold} монет` : ' — условие выполнялось, награда не забиралась'}</li>`)}</ul>
      </details>` : ''}`;
}

function renderArchive(view) {
  const purchases = [...view.purchases].sort((a, b) => b.ts - a.ts);
  const leisure = save.log.filter(e => !e.deleted && e.type === 'leisure').sort((a, b) => b.ts - a.ts);
  const habits = [...view.habits.values()];
  const goals = Object.entries(view.goals).filter(([, n]) => n);
  return html`
    <p class="explain">Магазин и учёт отдыха закрыты. Баланс, прошлые покупки и награды сохранены здесь; новых покупок и выдач золота за старые ачивки нет.</p>
    <p>Золото: ${goldLabel(view.gold)}</p>
    <details class="info" data-details="arch-buy" ${detailsAttr('arch-buy')}><summary>Покупки (${purchases.length})</summary>
      ${purchases.length ? html`<table class="archive-table">${purchases.map(e => html`<tr><td>${fmtDay(cDayKey(e.ts))}</td><td>${REWARDS.find(r => r.id === e.rewardId)?.name ?? e.rewardId}${e.minutes ? ` (${e.minutes} мин)` : ''}</td><td>${e.cost}</td></tr>`)}</table>` : html`<p class="muted">Покупок не было.</p>`}
    </details>
    <details class="info" data-details="arch-leisure" ${detailsAttr('arch-leisure')}><summary>Записи отдыха (${leisure.length})</summary>
      ${leisure.length ? html`<table class="archive-table">${leisure.slice(0, 50).map(e => html`<tr><td>${fmtDay(cDayKey(e.start))}</td><td>${fmtTime(e.start)}–${fmtTime(e.end)}</td><td>${leisureCategoryName(e.category)}</td></tr>`)}</table>${leisure.length > 50 ? html`<p class="muted">Показаны последние 50.</p>` : ''}` : html`<p class="muted">Записей не было.</p>`}
    </details>
    ${habits.length || goals.length ? html`<details class="info" data-details="arch-goals" ${detailsAttr('arch-goals')}><summary>Прежние ориентиры</summary><ul>
      ${habits.map(h => html`<li>Привычка: ${habitName(h)}${h.target ? ` · ориентир ${h.target}` : ''}</li>`)}
      ${goals.map(([id, n]) => html`<li>${GOALS.find(g => g.id === id)?.name ?? id}: ${n}</li>`)}
    </ul></details>` : ''}`;
}

function renderGoals(view) {
  return html`
    <form class="goals-form" data-form="goals" novalidate>
      <p class="explain">Цель задаёшь сам. Невыполненная неделя не становится долгом и ничего не блокирует. 0 — без цели.</p>
      ${GOALS.map(g => html`<label>${g.name}
        <input name="${g.id}" inputmode="numeric" pattern="[0-9]*" value="${view.goals[g.id] ?? 0}" data-fkey="goal:${g.id}"></label>`)}
      ${errLine('goals')}
      <button class="btn primary small" type="submit">Сохранить цели</button>
    </form>`;
}

function renderHabits(view) {
  const today = todayKey();
  const list = [...view.habits.values()];
  return html`
    <p class="explain">Отслеживание строится на записях развлечений (раздел «Сегодня» → «Развлечения»). Игра показывает динамику и не оценивает занятие как вредное. Отсутствие записей не означает, что поведения не было.</p>
    ${list.map(h => {
      const st = habitStats(h, save.log, today);
      const unit = h.metric === 'minutes' ? (x => fmtMinutes(x)) : (x => `${x} ${plural(x, ['день', 'дня', 'дней'])}`);
      const diff = st.cur.value - st.prev.value;
      return html`
        <div class="habit">
          <p><b>${habitName(h)}</b> <small class="muted">· ${HABIT_OPTIONS.metric[h.metric]} за неделю${h.target ? ` · ориентир: не больше ${unit(h.target)}` : ''}</small></p>
          <p>Эта неделя: <b>${unit(st.cur.value)}</b> <small class="muted">(дней с записями: ${st.cur.data} из ${st.cur.days})</small></p>
          <p>Те же дни прошлой недели: ${unit(st.prev.value)} <small class="muted">(дней с записями: ${st.prev.data} из ${st.prev.days})</small>${st.prev.data && st.cur.data ? ` · ${diff === 0 ? 'без изменений' : diff < 0 ? `меньше на ${unit(-diff)}` : `больше на ${unit(diff)}`}` : ''}</p>
          <p>Среднее за ${st.avgWeeks ? `${st.avgWeeks} ${plural(st.avgWeeks, ['неделю', 'недели', 'недель'])} с записями` : 'прошлые недели'}: ${st.avg === null ? 'нет записей' : unit(st.avg)}</p>
          ${h.target ? html`<p>${!st.cur.data ? 'На этой неделе записей пока нет — сравнивать с ориентиром рано' : st.cur.value <= h.target ? `В пределах ориентира: ${unit(st.cur.value)} из ${unit(h.target)}` : `Выше ориентира на ${unit(st.cur.value - h.target)}`}</p>` : ''}
          <button class="btn small" data-a="habit-off" data-habit="${h.id}">Не отслеживать</button>
        </div>`;
    })}
    <form class="habit-form" data-form="habit" novalidate>
      <h4>Отслеживать поведение</h4>
      <label>Что <select name="cat"><option value="any">Все развлечения</option>${LEISURE.categories.map(c => html`<option value="${c.id}">${c.name}</option>`)}</select></label>
      <label>Когда <select name="when">${Object.entries(HABIT_OPTIONS.when).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label>
      <label>Дни <select name="days">${Object.entries(HABIT_OPTIONS.days).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label>
      <label>Считать <select name="metric">${Object.entries(HABIT_OPTIONS.metric).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></label>
      <label>Свой ориентир на неделю (не больше), 0 — без ориентира <input name="target" inputmode="numeric" pattern="[0-9]*" value="0"></label>
      ${errLine('habit')}
      <button class="btn primary small" type="submit">Отслеживать</button>
    </form>`;
}

// ===== Фото =====
function photoProfile() { return currentUser?.id ?? 'local'; }

async function loadPhotos() {
  const prof = photoProfile();
  try {
    const list = await listPhotos(prof);
    if (prof !== photoProfile()) return; // профиль сменился, пока читали
    for (const url of S.photos.urls.values()) URL.revokeObjectURL(url);
    S.photos.urls = new Map(list.map(p => [p.id, URL.createObjectURL(p.blob)]));
    S.photos.list = list;
    S.photos.error = '';
  } catch (e) {
    S.photos.list = [];
    S.photos.error = photoErrorText(e);
  }
  S.photos.loaded = true;
  render();
}

function onProfileChange() {
  S.photos.loaded = false;
  S.photos.list = [];
  for (const url of S.photos.urls.values()) URL.revokeObjectURL(url);
  S.photos.urls = new Map();
  S.photos.a = '';
  S.photos.b = '';
  loadPhotos();
}

function renderPhotos(view) {
  const P = S.photos;
  const list = P.list;
  const T = view.training;
  const pa = list.find(p => p.id === P.a);
  const pb = list.find(p => p.id === P.b);
  let compare = '';
  if (pa && pb) {
    const [x, y] = pa.date <= pb.date ? [pa, pb] : [pb, pa];
    const between = [...T.byDay].filter(([d]) => d > x.date && d <= y.date).reduce((t, [, l]) => t + l.length, 0);
    const changes = [];
    for (const s of T.series.values()) {
      const at = d => [...s.sessions].filter(z => z.day <= d).pop();
      const a = at(x.date);
      const b = at(y.date);
      if (!b || (a && a.woId === b.woId)) continue;
      changes.push(`${s.def.name} (${s.def.varName.toLowerCase()}${s.kg !== undefined ? `, ${fmtNum(s.kg)} кг` : ''}): ${a ? `${patternText(a.sets, s.def.measure)} → ` : 'новое: '}${patternText(b.sets, s.def.measure)}${a && b.best !== a.best ? ` (лучший подход ${a.best} → ${b.best})` : ''}`);
    }
    compare = html`
      <div class="photo-compare">
        <figure><img src="${P.urls.get(x.id)}" alt="Фото ${fmtDay(x.date)}"><figcaption>${fmtDay(x.date)}${x.caption ? ` · ${x.caption}` : ''}</figcaption></figure>
        <figure><img src="${P.urls.get(y.id)}" alt="Фото ${fmtDay(y.date)}"><figcaption>${fmtDay(y.date)}${y.caption ? ` · ${y.caption}` : ''}</figcaption></figure>
      </div>
      <p>Между ${fmtDay(x.date)} и ${fmtDay(y.date)}: ${between} ${plural(between, WORKOUT)}.</p>
      ${changes.length ? html`<ul class="sum-lines">${changes.map(c => html`<li>${c}</li>`)}</ul>` : html`<p class="muted">Изменений в упражнениях за этот период нет в записях.</p>`}`;
  }
  return html`
    <section class="photos" id="g-photos" aria-label="Фотохронология">
      <h4>Профиль тела · фото на этом устройстве</h4>
      <p class="explain">Фото хранятся только в этом браузере на этом устройстве${currentUser ? ' и видны только при входе в этот аккаунт' : ' (без входа)'}. Они не попадают в синхронизацию, обычный экспорт и репозиторий. Тренировки без фото работают как обычно.</p>
      ${P.error ? html`<p class="field-error" role="alert">⚠️ ${P.error}</p>` : ''}
      <form class="photo-form" data-form="photo" novalidate>
        <label>Снимок <input type="file" name="file" accept="image/*"></label>
        <label>Дата <input type="date" name="date" value="${todayKey()}" max="${todayKey()}"></label>
        <label>Подпись — по желанию <input name="caption" maxlength="200" autocomplete="off"></label>
        <button class="btn primary small" type="submit" ${P.busy ? 'disabled' : ''}>${P.busy ? 'Сохраняю…' : 'Сохранить фото'}</button>
      </form>
      ${!P.loaded ? html`<p class="muted">Загружаю фото…</p>` : list.length ? html`
        <ul class="photo-list">${list.map(p => html`
          <li>
            <img src="${P.urls.get(p.id)}" alt="Фото ${fmtDay(p.date)}${p.caption ? `: ${p.caption}` : ''}" loading="lazy">
            <span>${fmtDay(p.date)}${p.caption ? ` · ${p.caption}` : ''}</span>
            <span class="photo-actions">
              <button class="link" data-a="photo-dl" data-photo="${p.id}">оригинал</button>
              <button class="link danger" data-a="photo-del" data-photo="${p.id}">удалить</button>
            </span>
          </li>`)}</ul>
        ${list.length >= 2 ? html`
          <div class="compare-pick">
            <label>Сравнить <select data-a="photo-a"><option value="">—</option>${list.map(p => html`<option value="${p.id}" ${P.a === p.id ? 'selected' : ''}>${fmtDay(p.date)}${p.caption ? ` · ${p.caption}` : ''}</option>`)}</select></label>
            <label>с <select data-a="photo-b"><option value="">—</option>${list.map(p => html`<option value="${p.id}" ${P.b === p.id ? 'selected' : ''}>${fmtDay(p.date)}${p.caption ? ` · ${p.caption}` : ''}</option>`)}</select></label>
          </div>` : ''}
        ${compare}
        <button class="btn small" data-a="photo-zip">Скачать все оригиналы (ZIP)</button>` : html`<p class="muted">Фото пока нет.</p>`}
    </section>`;
}

async function savePhoto(form) {
  const file = form.file.files[0];
  const date = form.date.value;
  if (!file) { S.photos.error = 'Выбери снимок'; render(); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { S.photos.error = 'Укажи дату снимка'; render(); return; }
  S.photos.busy = true;
  S.photos.error = '';
  render();
  try {
    await addPhoto(photoProfile(), file, date, form.caption.value.trim());
    showMessage('Фото сохранено на этом устройстве');
    await loadPhotos();
  } catch (e) {
    S.photos.error = photoErrorText(e);
  }
  S.photos.busy = false;
  render();
}

// ===== Обработчики =====
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.dataset?.fkey) return;
  S.inputs.set(el.dataset.fkey, el.value);
  // Подпись кнопки подхода показывает ровно то, что будет записано
  const form = el.closest('[data-form="set"]');
  if (form) {
    const w = currentWorkout();
    const it = w?.items.get(form.dataset.item);
    if (it) {
      const prefix = `wo:${w.id}:${it.id}`;
      const btn = form.querySelector('[data-set-btn]');
      if (btn) btn.textContent = setButtonLabel(prefix, it.def, setHint(getState().training, w, it).hint, it.active.length + 1);
    }
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.matches('[data-a="variant"]')) {
    const w = currentWorkout();
    if (w) writeActs([{ k: 'wo-item', woId: w.id, itemId: el.dataset.item, op: 'variant', varId: el.value }]).then(() => {
      // ориентир — по ряду нового варианта
      const T = getState().training;
      const it = T.map.get(w.id)?.items.get(el.dataset.item);
      const target = it ? itemTarget(T, it.exId, it.varId) : undefined;
      if (target) writeActs([{ k: 'wo-item', woId: w.id, itemId: it.id, op: 'target', target }]).then(render);
      else render();
    });
  } else if (el.matches('[data-goalf]')) {
    S.goalForm[el.dataset.goalf] = el.value;
    if (el.dataset.goalf === 'exId') S.goalForm.varId = null;
    S.goalWarn = null;
    render();
  } else if (el.matches('[data-a="photo-a"]')) { S.photos.a = el.value; render(); }
  else if (el.matches('[data-a="photo-b"]')) { S.photos.b = el.value; render(); }
});

document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;
  if (kind === 'set') confirmSet(form.dataset.item);
  else if (kind === 'setfix') fixSet(form.dataset.set, false);
  else if (kind === 'target') setTarget(form.dataset.item, inputVal(`target:${form.dataset.item}`));
  else if (kind === 'custom') addCustomExercise(form);
  else if (kind === 'read') saveBookmark(form.dataset.book);
  else if (kind === 'reread') saveBookmark(form.dataset.book, { mode: 'reread' });
  else if (kind === 'readfix') fixRead(form.dataset.read, false);
  else if (kind === 'book-add') addBook(form);
  else if (kind === 'book-edit') editBook(form, form.dataset.book);
  else if (kind === 'photo') savePhoto(form);
  else if (kind === 'goal-new') createGoal(form);
  else if (kind === 'goal-edit') editGoal(form, form.dataset.goal);
  else if (kind === 'goals') {
    const payloads = [];
    const goals = getState().goals;
    for (const g of GOALS) {
      const n = parseNum(form[g.id].value);
      if (!Number.isInteger(n) || n < 0 || n > g.max) { S.errors.goals = `${g.name}: целое число от 0 до ${g.max}`; render(); return; }
      if ((goals[g.id] ?? 0) !== n) payloads.push({ k: 'goal-set', goalId: g.id, value: n });
    }
    delete S.errors.goals;
    if (!payloads.length || await writeActs(payloads)) showMessage('Цели сохранены');
    render();
  } else if (kind === 'habit') {
    const target = parseNum(form.target.value);
    if (!Number.isInteger(target) || target < 0) { S.errors.habit = 'Ориентир — целое число от 0'; render(); return; }
    delete S.errors.habit;
    const p = { k: 'habit-set', habitId: crypto.randomUUID(), cat: form.cat.value, when: form.when.value, days: form.days.value, metric: form.metric.value, target };
    if (await writeActs([p])) showMessage(`Отслеживается: ${habitName(p)}`);
    render();
  }
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled || b.tagName === 'SELECT') return;
  const a = b.dataset.a;
  const d = b.dataset;
  switch (a) {
    case 'step': {
      const inp = document.querySelector(`input[data-fkey="${CSS.escape(d.fkey)}"]`);
      if (!inp) return;
      const delta = Number(d.delta);
      const decimal = !Number.isInteger(delta);
      const cur = parseNum(inp.value, { decimal });
      const base = Number.isFinite(cur) ? cur : (parseNum(inp.placeholder, { decimal }) ?? 0);
      const next = Math.max(0, Math.round((base + (Number.isFinite(cur) ? delta : 0)) * 10) / 10);
      inp.value = String(next).replace('.', ',');
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    case 'flow-back': closeFlow(); return;
    case 'wo-quick': startWorkout({ src: 'free' }); return;
    case 'wo-pick': startWorkout({ src: 'free', pickId: d.pick }); return;
    case 'plan-add': S.planAdd = true; render(); return;
    case 'plan-add-close': S.planAdd = false; render(); return;
    case 'plan-item': addPlanItem(JSON.parse(d.ref)); return;
    case 'pick-tomorrow': movePick(d.pick, cAddDays(todayKey(), 1)); return;
    case 'pick-remove': removePick(d.pick); return;
    case 'book-go': await selectBook(d.book); document.getElementById(`page-${d.book}`)?.focus(); return;
    case 'day': openFlow('day', { day: d.day }); return;
    case 'goal-new': {
      S.goalForm = { type: getState().books.list.length ? 'read' : 'skill' };
      S.goalWarn = null;
      ui.flow = null;
      ui.screen = 'quests';
      saveUi(); applyUi(); render();
      document.querySelector('[data-form="goal-new"]')?.scrollIntoView({ block: 'start' });
      return;
    }
    case 'goal-type': S.goalForm = { type: d.type }; S.goalWarn = null; delete S.errors.goal; render(); return;
    case 'goal-cancel': goalFormReset(); render(); return;
    case 'goal-suggest': {
      const sg = S.goalWarn?.suggest;
      if (sg) { S.inputs.set('goal:n', String(sg.n)); S.inputs.set('goal:m', String(sg.m)); S.goalWarn = null; render(); }
      return;
    }
    case 'goal-go': goalGo(d.goal); return;
    case 'goal-plan': addPlanItem({ kind: 'goal', goalId: d.goal }); return;
    case 'goal-edit': S.goalEdit = d.goal; render(); return;
    case 'goal-edit-cancel': S.goalEdit = null; render(); return;
    case 'goal-status': goalStatus(d.goal, d.value); return;
    case 'goal-show': ui.flow = null; ui.screen = 'quests'; saveUi(); applyUi(); render(); document.getElementById(`goal-${d.goal}`)?.scrollIntoView({ block: 'start' }); return;
    case 'stage-done': stageToggle(d.project, d.stage, true); return;
    case 'stage-toggle': {
      const st = getState().projects.get(d.project)?.stages.get(d.stage);
      if (st) stageToggle(d.project, d.stage, !st.done);
      return;
    }
    case 'wo-free': startWorkout({ src: 'free' }); return;
    case 'wo-repeat': startWorkout({ src: 'repeat', ref: d.wo }); return;
    case 'wo-program': startWorkout({ src: 'program', ref: d.ref, pickId: d.pick }); return;
    case 'wo-tpl': startWorkout({ src: 'template', ref: d.ref }); return;
    case 'wo-open': openFlow('workout', { woId: d.wo }); return;
    case 'wo-sum': openFlow('wo-sum', { woId: d.wo }); return;
    case 'wo-fix': openFlow('workout', { woId: d.wo }); return;
    case 'wo-finish': finishWorkout(); return;
    case 'picker': S.picker = !S.picker; render(); return;
    case 'custom': S.custom = true; render(); document.querySelector('.custom-form input')?.focus(); return;
    case 'wo-add': addExercise(d.ex, d.var); return;
    case 'item': itemAction(d.op, d.item); return;
    case 'set-edit': S.editSet = d.set; render(); document.querySelector('.set.editing input')?.focus(); return;
    case 'set-cancel': S.editSet = null; render(); return;
    case 'set-del': fixSet(d.set, true); return;
    case 'target-edit': S.editTarget = d.item; render(); return;
    case 'target-cancel': S.editTarget = null; render(); return;
    case 'tpl-save': saveTemplate(d.wo); return;
    case 'book-add': S.addBook = true; openFlow('shelf'); document.querySelector('[data-form="book-add"] input')?.focus(); return;
    case 'book-add-cancel': S.addBook = false; S.errors = {}; render(); return;
    case 'shelf': openFlow('shelf'); return;
    case 'book-open': openFlow('book', { bookId: d.book }); return;
    case 'book-open-hero': openFlow('book', { bookId: d.book }); return;
    case 'book-select': await selectBook(d.book); if (ui.flow?.kind === 'shelf') closeFlow('today'); return;
    case 'book-edit': S.editBook = d.book; render(); return;
    case 'book-edit-cancel': S.editBook = null; S.errors = {}; render(); return;
    case 'book-archive': setBookArchived(d.book, d.value === '1'); return;
    case 'focus-page': document.getElementById(`page-${d.book}`)?.focus(); return;
    case 'read-as-fix': if (S.readBack) fixLastRead(S.readBack.bookId, S.readBack.page); return;
    case 'read-back-cancel': S.readBack = null; render(); return;
    case 'read-sum': openFlow('read-sum', { readId: d.read }); return;
    case 'read-edit': S.editRead = d.read; render(); return;
    case 'read-edit-cancel': S.editRead = null; render(); return;
    case 'read-del': fixRead(d.read, true); return;
    case 'go-branch': goHero(d.branch); return;
    case 'branch': {
      ui.open[d.id] = !branchOpen(d.id) || b.classList.contains('dir-card');
      saveUi();
      render();
      if (b.classList.contains('dir-card')) document.getElementById(d.id)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      return;
    }
    case 'hint-later': setHintState(d.hint, { later: todayKey() }); render(); return;
    case 'hint-off': setHintState(d.hint, { off: true }); render(); showMessage('Подсказка отключена. Вернуть: «Герой» → «Подсказки»'); return;
    case 'hint-go': {
      const t = d.target;
      if (t === 'book-add') { S.addBook = true; openFlow('shelf'); }
      else if (t === 'wo-free') startWorkout({ src: 'free' });
      else if (t === 'goal-new') b.ownerDocument.querySelector('[data-a="goal-new"]')?.click();
      else if (t === 'photos') { ui.open['g-body'] = true; goHero('g-body'); document.getElementById('g-photos')?.scrollIntoView(); }
      else if (t === 'export') exportSave();
      return;
    }
    case 'hints-reset': try { localStorage.removeItem(hintKey()); } catch (err) { /* нет доступа */ } render(); showMessage('Подсказки снова включены'); return;
    case 'habit-off': if (await writeActs([{ k: 'habit-set', habitId: d.habit, off: true }])) showMessage('Больше не отслеживается'); render(); return;
    case 'photo-dl': {
      const p = S.photos.list.find(x => x.id === d.photo);
      if (p) downloadBlob(p.blob, p.name || `photo-${p.date}.jpg`);
      return;
    }
    case 'photo-del': {
      const p = S.photos.list.find(x => x.id === d.photo);
      if (!p || !(await ask(`Удалить фото от ${fmtDay(p.date)} с этого устройства? Если нет сохранённого оригинала, восстановить его будет нельзя.`, { ok: 'Удалить фото', danger: true }))) return;
      try {
        await deletePhoto(p.id);
        showMessage('Фото удалено');
      } catch (err) {
        S.photos.error = photoErrorText(err);
      }
      await loadPhotos();
      return;
    }
    case 'photo-zip': {
      try {
        downloadBlob(await zipPhotos(S.photos.list), `life-rpg-photos-${todayKey()}.zip`);
      } catch (err) {
        S.photos.error = 'Не удалось собрать архив: ' + err.message;
        render();
      }
      return;
    }
    default:
  }
});
