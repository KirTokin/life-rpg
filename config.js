// ===== Конфиг: статы =====
const STATS = [
  { id: 'strength',   name: 'Сила',         icon: 'assets/icons/strength.svg',   color: '#b33a2a' },
  { id: 'endurance',  name: 'Выносливость', icon: 'assets/icons/endurance.svg',  color: '#5f8f4e' },
  { id: 'intellect',  name: 'Интеллект',    icon: 'assets/icons/intellect.svg',  color: '#4a78b0' },
  { id: 'charisma',   name: 'Харизма',      icon: 'assets/icons/charisma.svg',   color: '#b08a3a' },
  { id: 'discipline', name: 'Дисциплина',   icon: 'assets/icons/discipline.svg', color: '#8a8796' },
];

// ===== Визуал =====
// Облики героя: minLevel по возрастанию, первый — с уровня 1
const AVATAR_TIERS = [
  { minLevel: 1,  name: 'Странник',         image: 'assets/avatars/tier-1.webp' },
  { minLevel: 5,  name: 'Послушник ордена', image: 'assets/avatars/tier-2.webp' },
  { minLevel: 10, name: 'Рыцарь пепла',     image: 'assets/avatars/tier-3.webp' },
  { minLevel: 15, name: 'Тёмный чемпион',   image: 'assets/avatars/tier-4.webp' },
  { minLevel: 20, name: 'Легенда бездны',   image: 'assets/avatars/tier-5.webp' },
];

const ASSETS = {
  gold: 'assets/icons/gold.svg',
  lock: 'assets/icons/lock.svg',
  trophy: 'assets/icons/trophy.svg',
  levelUp: 'assets/effects/level-up.webp',
  achievement: 'assets/effects/achievement.webp',
  background: statId => `assets/backgrounds/${statId}.webp`,
};

// ===== Конфиг: старые квесты (архив и шаблоны плана) =====
// С версии «Квесты как долгие цели» эти записи — не цели. Пункты из PLAN_TEMPLATES остаются добровольными
// шаблонами плана дня (разовые развивающие действия). Остальные — архив: история и прежние награды
// сохраняются, в выбор не попадают. Силовые и чтение заменены тренировкой и книжной полкой.
// id не менять: по ним считается история.
// limit: сколько раз за период (day — сутки, week — неделя с понедельника)
const QUESTS = [
  { id: 'gym',       stat: 'strength',   name: 'Силовая тренировка 45+ мин',      xp: 60, limit: { period: 'day',  max: 1 }, goal: '2–3 р/нед',
    group: 'strength-session' },
  // Домашняя силовая: с STRENGTH_GROUPS[…].from — программа с отметками подходов и частичной наградой.
  // До этой даты действует прежний формат (legacy): одно нажатие, 25 XP.
  { id: 'home-str',  stat: 'strength',   name: 'Силовая дома — стартовая программа', xp: 40, gold: 20,
    limit: { period: 'day',  max: 1 }, goal: '2 р/нед (пн/чт)', group: 'strength-session', program: 'home-strength-v1',
    desc: 'Пять упражнений на всё тело. Отмечай выполненные подходы; можно сохранить частичный результат.',
    legacy: { until: '2026-11-23', name: 'Домашняя силовая 20 мин', xp: 25 } },
  { id: 'cardio',    stat: 'endurance',  name: 'Умеренное кардио 30 мин',         xp: 30, limit: { period: 'day',  max: 1 }, goal: '3 р/нед' },
  { id: 'cardio-hi', stat: 'endurance',  name: 'Интенсивное кардио 25+ мин',      xp: 35, limit: { period: 'day',  max: 1 }, goal: '2 р/нед' },
  { id: 'steps',     stat: 'endurance',  name: '8 000+ шагов',                    xp: 10, limit: { period: 'day',  max: 1 }, goal: '5 р/нед' },
  { id: 'read',      stat: 'intellect',  name: 'Чтение 30 мин',                   xp: 20, limit: { period: 'day',  max: 2 }, goal: '5 р/нед',
    guide: { firstStep: 'Открой книгу на закладке и начни читать.', done: 'Прочитаны примерно 30 минут; место остановки отмечено.',
      note: 'Один сеанс чтения засчитывается один раз: как 10 или как 30 минут.' } },
  { id: 'study',     stat: 'intellect',  name: 'Учёба/курс 45 мин',               xp: 45, limit: { period: 'day',  max: 1 }, goal: '3 р/нед' },
  { id: 'notes',     stat: 'intellect',  name: 'Конспект прочитанного',           xp: 10, limit: { period: 'day',  max: 1 }, goal: '3 р/нед' },
  { id: 'contact',   stat: 'charisma',   name: 'Звонок/встреча с близким',        xp: 20, limit: { period: 'day',  max: 1 }, goal: '4 р/нед' },
  { id: 'speech',    stat: 'charisma',   name: 'Практика речи 15 мин (видео)',    xp: 20, limit: { period: 'day',  max: 1 }, goal: '3 р/нед' },
  { id: 'network',   stat: 'charisma',   name: 'Новое знакомство/нетворкинг',     xp: 45, limit: { period: 'week', max: 2 }, goal: '1 р/нед' },
  { id: 'present',   stat: 'charisma',   name: 'Выступление/презентация',         xp: 80, limit: { period: 'week', max: 2 }, goal: 'по возможности' },
  { id: 'sleep',     stat: 'discipline', name: 'Сон 7+ часов',                    xp: 10, limit: { period: 'day',  max: 1 }, goal: 'ежедневно' },
  { id: 'wakeup',    stat: 'discipline', name: 'Подъём в запланированное время',  xp: 10, limit: { period: 'day',  max: 1 }, goal: '5 р/нед' },
  { id: 'no-phone',  stat: 'discipline', name: 'Без соцсетей до обеда',           xp: 10, limit: { period: 'day',  max: 1 }, goal: '5 р/нед' },
  { id: 'review',    stat: 'discipline', name: 'Недельный обзор и план',          xp: 30, limit: { period: 'week', max: 1 }, goal: '1 р/нед' },

  // ===== Квесты с подсказкой «первый шаг / готово, когда» (guide) =====
  {
    id: 'read-start-10', stat: 'intellect', name: 'Чтение — 10 минут', xp: 10,
    limit: { period: 'day', max: 1 }, goal: 'каждый день',
    guide: {
      firstStep: 'Открой книгу на закладке и начни читать.',
      done: 'Прочитаны примерно 10 минут; место остановки отмечено в книге.',
      hint: 'Можно продолжить, если хочется.',
      note: 'Один сеанс чтения засчитывается один раз: как 10 или как 30 минут.',
    },
  },
  {
    id: 'work-focus-20', stat: 'discipline', name: 'Рабочий фокус — 20 минут', xp: 10,
    limit: { period: 'day', max: 3 }, goal: 'до 3 подходов в день',
    guide: {
      firstStep: 'Открой текущую задачу и выбери один конкретный шаг.',
      done: 'Около 20 минут работы над выбранным шагом; результат и следующий шаг сохранены в рабочем документе.',
      example: 'Список вопросов, разобранные исходные данные или черновик одного раздела.',
      hint: 'Этот блок помогает начать. После него продолжается обычный рабочий день.',
    },
  },
  {
    id: 'write-start-10', stat: 'intellect', name: 'Писать — 10 минут', xp: 10,
    limit: { period: 'day', max: 1 }, goal: 'творчество',
    guide: {
      firstStep: 'Открой собственный текст или пустой документ.',
      done: 'Около 10 минут писал или дорабатывал собственный художественный текст; результат сохранён.',
      hint: 'Объём и качество не важны — важно, что текст сдвинулся.',
    },
  },
];

// Добровольные шаблоны плана дня: разовые развивающие действия. Их выполнение засчитывает день развития.
const PLAN_TEMPLATES = ['work-focus-20', 'write-start-10', 'study', 'notes', 'contact', 'speech', 'network', 'present',
  'cardio', 'cardio-hi', 'steps', 'review'];
// Старые квесты, которые теперь — фактическое чтение или тренировка (не шаблоны плана)
const LEGACY_READING_QUESTS = ['read', 'read-start-10'];
const LEGACY_WORKOUT_QUESTS = ['gym', 'home-str'];

// ===== План: направления, минимумы, бонусы, последствия =====
// Направление — поле плана, не характеристика героя. Одно выполнение покрывает одно направление.
// Игровой день — 04:00–04:00 (HEALTH.dayStartHour), неделя — с понедельника 04:00.
// Правила действуют с активации: дневные — со следующего игрового дня, недельные — со следующего понедельника.
// Изменить правила: ДОБАВЬТЕ версию в versions с новым rv и поднимите PLAN.rulesVersion.
// v3 (Life RPG 2.0): обязательных минимумов, бонусов и поправок к отдыху нет. Активируется при первом
// открытии 2.0. Бонусы, уже заработанные по v1/v2, сохраняются; поправки к отдыху с дня активации не действуют.
const PLAN = {
  rulesVersion: 3,
  directions: {
    work:   'Работа',
    learn:  'Чтение / обучение',
    body:   'Физическая активность',
    strength: 'Силовая программа',
    create: 'Творчество',
    social: 'Общение / речь',
  },
  versions: {
    1: {
      workdays: [1, 2, 3, 4, 5],             // пн–пт: 0 — вс … 6 — сб
      daily: { workday: ['work', 'learn'], weekend: ['learn'] },
      weekly: { body: 2, create: 1, social: 1 }, // сколько разных игровых дней за неделю
      questDirs: {
        'work-focus-20': 'work',
        'read-start-10': 'learn', 'read': 'learn', 'study': 'learn',
        'gym': 'body', 'home-str': 'body', 'cardio': 'body', 'cardio-hi': 'body', 'steps': 'body',
        'write-start-10': 'create',
        'contact': 'social', 'speech': 'social', 'network': 'social', 'present': 'social',
      },
      dayBonus: 5,           // все дневные направления дня выполнены
      weekBonus: 10,         // все недельные направления недели выполнены
      dailyPenalty: 15,      // минут переходного запаса на следующий день за каждое невыполненное дневное
      dailyPenaltyMax: 30,
      weeklyPenalty: 15,     // минут в следующий понедельник за каждое невыполненное недельное
      weeklyPenaltyMax: 30,
      totalPenaltyMax: 60,
    },
    // v2: недельное «физическая активность 2 разных дня» заменено на «Силовая программа: объём 2».
    // Объём: домашняя программа — доля выполненных подходов, зал — 1. Дневные требования — как в v1.
    // Недельные правила v2 — с первой полной недели после активации, но не раньше weeklyNotBefore.
    2: {
      workdays: [1, 2, 3, 4, 5],
      daily: { workday: ['work', 'learn'], weekend: ['learn'] },
      weekly: { create: 1, social: 1 },          // разных игровых дней за неделю
      weeklyVolume: { strength: 2 },             // сумма вклада за неделю
      weeklyNotBefore: '2026-11-23',
      questDirs: {
        'work-focus-20': 'work',
        'read-start-10': 'learn', 'read': 'learn', 'study': 'learn',
        'gym': 'strength', 'home-str': 'strength',
        'cardio': 'body', 'cardio-hi': 'body', 'steps': 'body',
        'write-start-10': 'create',
        'contact': 'social', 'speech': 'social', 'network': 'social', 'present': 'social',
      },
      dayBonus: 5,
      weekBonus: 10,
      dailyPenalty: 15,
      dailyPenaltyMax: 30,
      weeklyPenalty: 15,     // одна поправка за каждое невыполненное недельное направление
      weeklyPenaltyMax: 30,
      totalPenaltyMax: 60,
    },
    // v3: выбор занятий — добровольный. Направления остаются подписями карточек.
    3: {
      workdays: [1, 2, 3, 4, 5],
      daily: { workday: [], weekend: [] },
      weekly: {},
      weeklyVolume: {},
      questDirs: {
        'work-focus-20': 'work',
        'read-start-10': 'learn', 'read': 'learn', 'study': 'learn',
        'gym': 'strength', 'home-str': 'strength',
        'cardio': 'body', 'cardio-hi': 'body', 'steps': 'body',
        'write-start-10': 'create',
        'contact': 'social', 'speech': 'social', 'network': 'social', 'present': 'social',
      },
      dayBonus: 0,
      weekBonus: 0,
      dailyPenalty: 0,
      dailyPenaltyMax: 0,
      weeklyPenalty: 0,
      weeklyPenaltyMax: 0,
      totalPenaltyMax: 0,
      noPenalties: true,     // поправки к отдыху не действуют с дня активации, включая хвост правил v2
    },
  },
};

// ===== Силовые занятия: общая недельная квота и восстановление =====
// Группа объединяет квесты с одинаковым group. Квота — занятий за игровую неделю (пн 04:00 — пн 04:00):
// завершённые (любой результат > 0), начатые и запланированные на сегодня/будущее вместе.
// Отдых — часов от последней нагрузки (последняя отметка рабочего подхода; у зала — время выполнения).
// Действует с игрового дня from; более ранние занятия правилами группы не пересчитываются.
const STRENGTH_GROUPS = {
  'strength-session': { name: 'Силовые занятия', maxPerWeek: 2, restHours: 48, from: '2026-11-23', preferredDays: [1, 4] },
};

// ===== Программы с отметками подходов =====
// Содержимое — данные: пункты с весом в прогрессе (подготовка — 0, рабочий подход — 1).
// Награда = floor(xp × доля) и отдельно floor(gold × доля). При старте занятия программа копируется
// в снимок: правка текста или нагрузки не меняет уже начатые и завершённые занятия.
// Новую версию — добавить с новым id, старые не редактировать по смыслу.
const PROGRAMS = {
  'home-strength-v1': {
    id: 'home-strength-v1', version: 1, questId: 'home-str', xp: 40, gold: 20, sets: 2,
    summary: 'Всё тело · около 25–35 минут',
    purpose: 'Первые две недели — освоение движений и регулярности. Понедельник и четверг — одна и та же программа. После первых четырёх занятий нагрузку стоит пересмотреть; сама игра её не повышает.',
    inventory: 'Разборная гантель или пара гантелей, коврик. Для опоры — прочная неподвижная поверхность подходящей высоты; скамья не обязательна. Не используй стеклянный, складной или скользящий стол и стул на колёсиках.',
    prep: {
      label: 'Подготовка и разминка сделаны',
      text: 'Освободи место, проверь крепления дисков. Сделай 5–7 минут лёгкой разминки: ходьба на месте, спокойные движения плечами и тазом, несколько неглубоких приседаний. Перед новым движением попробуй несколько повторений без веса или с минимальной нагрузкой.',
      note: 'Разминочные и пробные повторения не отмечаются как рабочие подходы. Разминка не отмечает зарядку в уходе за собой.',
    },
    order: 'Можно идти по порядку: оба подхода упражнения, затем следующее. Это не круг на скорость. Отдых между подходами — ориентир 90–120 секунд, можно дольше, до спокойного дыхания. Таймер не обязателен.',
    loadHint: 'Выбирай вариант и вес, с которыми движение остаётся контролируемым и в конце есть запас примерно 2–3 повторения. Не работай до отказа ради награды. Не задерживай дыхание.',
    progression: 'Когда в двух последовательных занятиях в обоих подходах упражнения достигнута верхняя граница с уверенной техникой и запасом, на следующем занятии можно немного увеличить вес или выбрать чуть более сложный вариант. Меняй один параметр. Используй минимальный доступный шаг веса; если он слишком велик, пока оставь прежний. После повышения допустимо вернуться к нижней границе повторов. Приседание: дальше — с лёгкой гантелью у груди; отжимание — от более низкой опоры. Мост и «рука и нога»: сначала качество и верхняя граница повторов, без утяжеления. Больший вес или число повторов не дают больше награды.',
    rangeNote: 'Диапазон повторений — ориентир, а не проверка. Можно отметить реально выполненный рабочий подход с меньшим числом повторов; короткая проба движения рабочим подходом не считается.',
    safety: 'При боли, головокружении или тошноте остановись. Можно сохранить сделанное и завершить частично; не продолжай ради 100%. Если симптомы повторяются, обсуди нагрузку с врачом.',
    coach: 'Приложение не проверяет технику. Для старта полезно одно ознакомительное занятие с квалифицированным тренером.',
    sources: [
      { label: 'ACSM — рекомендации по силовым тренировкам, 2026 (англ.)', url: 'https://acsm.org/resistance-training-guidelines-update-2026/' },
      { label: 'Mayo Clinic — силовые тренировки (англ.)', url: 'https://www.mayoclinic.org/healthy-lifestyle/fitness/in-depth/strength-training/art-20046670' },
    ],
    exercises: [
      { id: 'squat', name: 'Приседание без веса', reps: '8–12', weight: true,
        variants: ['Без веса', 'Вставание со стула', 'С лёгкой гантелью у груди'],
        hint: 'Стопы примерно на ширине плеч, вся стопа на полу. Опускайся на комфортную глубину, колени движутся по направлению носков. Вставай без рывка. При необходимости начни с вставания с устойчивого стула.',
        links: [{ label: 'Техника (англ.)', url: 'https://www.acefitness.org/resources/everyone/exercise-library/135/bodyweight-squat/' }] },
      { id: 'push', name: 'Отжимание в доступном варианте', reps: '6–12',
        variants: ['От стены', 'От высокой опоры', 'От низкой опоры', 'С колен на коврике'],
        hint: 'Начни от стены либо высокой устойчивой опоры; если легко — от более низкой опоры или с колен на коврике. Корпус держи ровно, поясницу не проваливай. Двигайся спокойно, локти не разводи строго в стороны.',
        links: [{ label: 'От стены (англ.)', url: 'https://www.nhs.uk/live-well/exercise/strength-exercises/' },
                { label: 'С колен (англ.)', url: 'https://www.acefitness.org/resources/everyone/exercise-library/13/bent-knee-push-up/' }] },
      { id: 'row', name: 'Тяга гантели одной рукой с опорой', reps: '8–12 каждой рукой', weight: true,
        sides: ['прав.', 'лев.'], setLabel: 'правой и левой рукой',
        variants: ['Опора рукой на бедро, разножка', 'Опора на устойчивую поверхность'],
        hint: 'Спина сохраняет нейтральное положение, корпус устойчив. Тяни локоть назад к тазу, не разворачивай туловище вслед за гантелью. Опускай вес плавно. Сначала более слабая сторона; второй рукой столько же повторений. Если трудно удержать положение в разножке — выбери устойчивую опору и сначала освой движение с лёгким весом.',
        links: [{ label: 'Техника (англ.; на странице — со скамьёй, дома — адаптация)', url: 'https://www.acefitness.org/resources/everyone/exercise-library/126/single-arm-row/' }] },
      { id: 'bridge', name: 'Ягодичный мост на полу', reps: '10–15',
        hint: 'Лёжа на спине, согни колени, стопы на полу. Подними таз за счёт ягодиц, не выгибая поясницу; спокойно опусти. В первом варианте без дополнительного веса.',
        links: [{ label: 'Техника (англ.)', url: 'https://www.nasm.org/resource-center/exercise-library/floor-bridge' }] },
      { id: 'bird-dog', name: 'Противоположные рука и нога на четвереньках', reps: '6–8 каждой стороной',
        sides: ['1-я ст.', '2-я ст.'], setLabel: 'обеими сторонами',
        variants: ['Рука и нога', 'Только рука', 'Только нога'],
        hint: 'Ладони под плечами, колени под тазом. Медленно вытяни противоположные руку и ногу, удержи 1–2 секунды и верни. Таз не разворачивай, поясницу не прогибай. Упрощение: двигать только рукой или только ногой, сохраняя устойчивость.',
        links: [{ label: 'Техника (англ.)', url: 'https://www.acefitness.org/resources/everyone/exercise-library/14/bird-dog/' }] },
    ],
  },
};

// Шаблоны рабочих задач: при создании копируются, дальше редактируются
const TASK_TEMPLATES = [
  { id: 'doc', name: 'Подготовка документа',
    stages: ['Собрать сведения', 'Уточнить требования', 'Подготовить черновик', 'Согласовать', 'Передать результат'] },
  { id: 'org', name: 'Организация работы',
    stages: ['Определить результат', 'Собрать вводные', 'Распределить действия', 'Проверить выполнение', 'Закрыть задачу'] },
];

// ===== Игровой день и базовый уход =====
// Игровой день начинается в dayStartHour (04:00): душ в 00:30 засчитывается вчерашнему дню.
// С версии 2.0 здоровья (HP), его потери за неотмеченный уход и закрытия магазина нет:
// базовые дела отмечаются добровольно. Полные дни ухода считаются с startDate.
const HEALTH = {
  dayStartHour: 4,
  startDate: '2026-11-16',
  // Полный день ухода — все дела одного дня (04:00–04:00). Бонус начисляется один раз за день.
  // Считается из журнала, отдельной записи нет.
  fullDayGold: 5,
};

// part: morning — утро, day — день, evening — вечер. id не менять: по ним считается история.
const CARE_TASKS = [
  { id: 'teeth-am',  part: 'morning', name: 'Почистить зубы утром',        doneMsg: 'Зубы почищены' },
  { id: 'exercise',  part: 'morning', name: 'Сделать зарядку — 5–10 минут', doneMsg: 'Зарядка сделана' },
  { id: 'breakfast', part: 'morning', name: 'Позавтракать',                doneMsg: 'Завтрак отмечен' },
  { id: 'lunch',     part: 'day',     name: 'Пообедать',                   doneMsg: 'Обед отмечен' },
  { id: 'water',     part: 'day',     name: 'Пить воду в течение дня',     doneMsg: 'Вода отмечена' },
  { id: 'outside',   part: 'day',     name: 'Побыть на улице не меньше 15 минут', doneMsg: 'Прогулка отмечена' },
  { id: 'dinner',    part: 'evening', name: 'Поужинать',                   doneMsg: 'Ужин отмечен' },
  { id: 'shower',    part: 'evening', name: 'Принять душ',                 doneMsg: 'Душ принят' },
  { id: 'teeth-pm',  part: 'evening', name: 'Почистить зубы перед сном',   doneMsg: 'Зубы почищены' },
];

const CARE_PARTS = { morning: 'Утро', day: 'День', evening: 'Вечер' };

// ===== Развлечения: учёт времени =====
// Игры, YouTube/видео, фильмы и сериалы — один общий счёт минут. День — как у ухода (04:00–04:00).
// Порядок расхода: сначала переходный запас дня, затем купленные минуты, затем долг.
// Переходный запас — временный стартовый допуск для постепенного сокращения, не цель.
// Чтобы изменить запас — ДОБАВЬТЕ версию в allowanceHistory с новой датой from; прошлое не пересчитывается.
const LEISURE = {
  maxBalance: 120,   // обычная покупка не поднимает запас купленных минут выше
  maxDebt: 120,      // долг к погашению не больше; полный перерасход остаётся в истории
  reviewAfterDays: 7,
  maxSessionMinutes: 1440,
  modes: {
    home:    'Рабочий день дома',
    office:  'Офис',
    weekend: 'Выходной',
  },
  // день недели (0 — вс … 6 — сб) → режим дня
  weekdayMode: { 0: 'weekend', 1: 'home', 2: 'office', 3: 'office', 4: 'home', 5: 'home', 6: 'weekend' },
  allowanceHistory: [
    { from: '2026-11-16', minutes: { home: 360, office: 120, weekend: 480 } },
  ],
  categories: [
    { id: 'games',  name: 'Игры' },
    { id: 'video',  name: 'YouTube / видео' },
    { id: 'movies', name: 'Фильмы / сериалы' },
    { id: 'mixed',  name: 'Смешанное' },
  ],
};

// ===== Life RPG 2.0: упражнения, книги, вехи =====
// Единицы измерения. field — где хранится основное число подхода; step — шаг ближайшего рубежа.
const MEASURES = {
  reps: { name: 'повторы', unit: 'повт.', field: 'reps', step: 1 },
  time: { name: 'секунды', unit: 'с', field: 'sec', step: 5 },
  load: { name: 'вес одной гантели и повторы', unit: 'повт.', field: 'reps', step: 1, kg: true },
};
// Стороны: none — обе стороны вместе или симметрично; each — одно число, выполнено каждой стороной;
// lr — левая и правая записываются раздельно. Для сравнения у lr берётся меньшая сторона.
const SIDES = ['none', 'each', 'lr'];

// Каталог упражнений. id упражнения и варианта не менять: по ним идут ряды сравнения.
// Вариант задаёт единицу (measure) и способ учёта сторон (sides). noun — формы слова для 1/2/5.
// Новую версию определений — поднять EXERCISE_DEFS_VERSION; старые id оставить.
const EXERCISE_DEFS_VERSION = 1;
const EXERCISES = [
  { id: 'squat', name: 'Приседание', noun: ['приседание', 'приседания', 'приседаний'],
    variants: [
      { id: 'bw', name: 'Без веса', measure: 'reps' },
      { id: 'chair', name: 'Вставание со стула', measure: 'reps' },
      { id: 'goblet', name: 'С гантелью у груди', measure: 'load' },
    ] },
  { id: 'pushup', name: 'Отжимание', noun: ['отжимание', 'отжимания', 'отжиманий'],
    variants: [
      { id: 'wall', name: 'От стены', measure: 'reps' },
      { id: 'high', name: 'От высокой опоры', measure: 'reps' },
      { id: 'low', name: 'От низкой опоры', measure: 'reps' },
      { id: 'knees', name: 'С колен', measure: 'reps' },
      { id: 'floor', name: 'Классическое от пола', measure: 'reps' },
    ] },
  { id: 'db-row', name: 'Тяга гантели одной рукой', noun: ['повтор', 'повтора', 'повторов'], eachLabel: 'каждой рукой',
    variants: [
      { id: 'thigh', name: 'Опора рукой на бедро', measure: 'load', sides: 'lr' },
      { id: 'support', name: 'Опора на устойчивую поверхность', measure: 'load', sides: 'lr' },
    ] },
  { id: 'db-curl', name: 'Сгибания рук с гантелями', noun: ['подъём', 'подъёма', 'подъёмов'], eachLabel: 'каждой рукой',
    variants: [
      { id: 'both', name: 'Обеими руками одновременно', measure: 'load' },
      { id: 'alt', name: 'Попеременно', measure: 'load', sides: 'each' },
      { id: 'hammer', name: 'Молотковый хват', measure: 'load' },
    ] },
  { id: 'glute-bridge', name: 'Ягодичный мост', noun: ['повтор', 'повтора', 'повторов'],
    variants: [{ id: 'floor', name: 'На полу', measure: 'reps' }] },
  { id: 'bird-dog', name: 'Рука и нога на четвереньках', noun: ['повтор', 'повтора', 'повторов'], eachLabel: 'каждой стороной',
    variants: [
      { id: 'full', name: 'Рука и нога', measure: 'reps', sides: 'each' },
      { id: 'arm', name: 'Только рука', measure: 'reps', sides: 'each' },
      { id: 'leg', name: 'Только нога', measure: 'reps', sides: 'each' },
    ] },
  { id: 'crunch', name: 'Скручивания', noun: ['скручивание', 'скручивания', 'скручиваний'],
    variants: [{ id: 'floor', name: 'Лёжа на полу', measure: 'reps' }] },
  { id: 'leg-raise', name: 'Подъёмы ног лёжа', noun: ['подъём', 'подъёма', 'подъёмов'],
    variants: [
      { id: 'bent', name: 'Согнутые ноги', measure: 'reps' },
      { id: 'straight', name: 'Прямые ноги', measure: 'reps' },
    ] },
  { id: 'plank', name: 'Планка', noun: ['секунда', 'секунды', 'секунд'],
    variants: [
      { id: 'forearms', name: 'На предплечьях', measure: 'time' },
      { id: 'knees', name: 'С колен', measure: 'time' },
    ] },
];

// Шаблоны тренировок из программ. Программа — только стартовый состав: ограничения её квеста
// (квота недели, отдых) не мешают записать выполненное в свободном занятии.
const WORKOUT_PROGRAMS = {
  'home-strength-v1': {
    name: 'Стартовая домашняя программа', sets: 2,
    items: [
      { exId: 'squat', varId: 'bw' }, { exId: 'pushup', varId: 'wall' }, { exId: 'db-row', varId: 'thigh' },
      { exId: 'glute-bridge', varId: 'floor' }, { exId: 'bird-dog', varId: 'full' },
    ],
  },
};

// Отметки подходов старой программы (session-mark) → упражнения 2.0. Вариант определяется по тексту
// выбранного варианта; без варианта, веса или с разными числами сторон запись остаётся в истории без сравнения.
const LEGACY_PROGRAM_MAP = {
  'home-strength-v1': {
    squat: { exId: 'squat', variants: { 'Без веса': 'bw', 'Вставание со стула': 'chair', 'С лёгкой гантелью у груди': 'goblet' } },
    push: { exId: 'pushup', variants: { 'От стены': 'wall', 'От высокой опоры': 'high', 'От низкой опоры': 'low', 'С колен на коврике': 'knees' } },
    row: { exId: 'db-row', variants: { 'Опора рукой на бедро, разножка': 'thigh', 'Опора на устойчивую поверхность': 'support' }, sides: ['r', 'l'] },
    bridge: { exId: 'glute-bridge', variants: {}, defaultVar: 'floor' },
    'bird-dog': { exId: 'bird-dog', variants: { 'Рука и нога': 'full', 'Только рука': 'arm', 'Только нога': 'leg' }, pairEqual: true },
  },
};

// Правила роста: параметры баланса 2.0. Меняются после приёмки здесь, в одном месте.
const GROWTH_RULES = {
  version: 1,
  bookMilestones: [25, 50, 75, 100],   // % конкретного тома
  targetWindow: 3,                     // ориентир — медиана до трёх последних сопоставимых занятий
  pauseDays: 5,                        // столько дней без действий — экран возвращения
  workoutStaleHours: 3,                // занятие прошлого игрового дня закрывается через столько часов после последнего действия
  rewards: {
    workout: { xp: 30, gold: 15, perDay: 1, stat: 'strength' },         // за завершённое занятие с подходами
    reading: { xpPerPage: 1, maxXpPerDay: 30, goldPerXp: 0.5, stat: 'intellect' }, // страницы дня
  },
};

// Добровольные цели недели. 0 — цель не задана.
const GOALS = [
  { id: 'workouts-week', name: 'Тренировок в неделю', unit: ['тренировка', 'тренировки', 'тренировок'], max: 14 },
  { id: 'reading-days-week', name: 'Дней с чтением в неделю', unit: ['день', 'дня', 'дней'], max: 7 },
];

// Отслеживаемое поведение строится на записях развлечений (интервалы и категории).
const HABIT_OPTIONS = {
  when: { any: 'в любое время', late: 'поздно — с 22:00 до 04:00' },
  days: { all: 'все дни', workdays: 'будни', weekend: 'выходные' },
  metric: { minutes: 'минуты', days: 'дни с этим занятием' },
};

// ===== Квесты — долгие цели игрока =====
// Ни одна цель не создаётся автоматически. Типы: чтение (до страницы или конца издания), навык
// (N подходов не меньше M в одной тренировке выбранного упражнения/варианта/веса), личный проект (этапы).
const QUEST_TYPES = {
  read: 'Чтение',
  skill: 'Навык',
  project: 'Личный проект',
};

// ===== Достижения 2.0 — открываются автоматически по фактам =====
// Условия считаются из журнала: исправление или отмена факта пересчитывает дату и основание.
// Золота и «Забрать награду» нет. Версия меняется при правке условий; старые id не переиспользовать.
const FEATS_VERSION = 1;
const FEATS = [
  { id: 'first-read', name: 'Первая страница в игре', desc: 'Первая запись чтения со страницами', cond: { type: 'reads', count: 1 } },
  { id: 'pages-100', name: 'Сто страниц', desc: '100 страниц, прочитанных в игре', cond: { type: 'pages', count: 100 } },
  { id: 'first-book', name: 'Первая дочитанная книга', desc: 'Дочитать в игре книгу до последней страницы', cond: { type: 'booksFinished', count: 1 } },
  { id: 'first-workout', name: 'Первая тренировка', desc: 'Завершённая тренировка с подтверждёнными подходами', cond: { type: 'workouts', count: 1 } },
  { id: 'workouts-month-4', name: 'Четыре тренировки за месяц', desc: 'Четыре завершённые тренировки в одном календарном месяце', cond: { type: 'workoutsInMonth', count: 4 } },
  { id: 'workouts-10', name: 'Десять тренировок', desc: '10 завершённых тренировок', cond: { type: 'workouts', count: 10 } },
  { id: 'pushup-3x8', name: 'Три по восемь', desc: 'Впервые 3 подхода по 8 отжиманий в любом варианте отжиманий', cond: { type: 'nxm', exId: 'pushup', n: 3, m: 8 } },
  { id: 'first-quest', name: 'Первая цель', desc: 'Выполнить первый личный квест', cond: { type: 'questsDone', count: 1 } },
  { id: 'first-project', name: 'Первый проект', desc: 'Завершить все этапы личного проекта', cond: { type: 'projectsDone', count: 1 } },
  { id: 'dev-days-7', name: 'Семь дней развития', desc: '7 дней с чтением, тренировкой или завершённым этапом', cond: { type: 'devDays', count: 7 } },
];

// ===== Архив: награды и прежние ачивки =====
// Магазин закрыт. REWARDS и ACHIEVEMENTS нужны только для истории: покупки, полученные награды и баланс
// видны в «Герой → Архив». Новых покупок и выдач золота за старые ачивки нет.
// ===== Конфиг: награды (цена = 80 🪙 × дни усилий) =====
// limit необязателен
const REWARDS = [
  { id: 'treat',  name: 'Любимая вкусняшка',          icon: '🍰', cost: 50,   limit: { period: 'week', max: 3 } },
  // retired: больше не продаётся, определение оставлено для истории старых покупок
  { id: 'series', name: 'Вечер сериала/игр (2 ч)',    icon: '🎬', cost: 80,   limit: { period: 'week', max: 3 }, retired: true },
  // Время развлечений: 1 монета = 3 минуты. minutes сохраняется в самой покупке
  { id: 'leisure-15', name: '15 минут развлечений',   icon: '🎮', cost: 5,  minutes: 15 },
  { id: 'leisure-30', name: '30 минут развлечений',   icon: '🎮', cost: 10, minutes: 30 },
  { id: 'leisure-60', name: '60 минут развлечений',   icon: '🎮', cost: 20, minutes: 60 },
  { id: 'dinner', name: 'Ужин в ресторане',           icon: '🍽️', cost: 250 },
  { id: 'game',   name: 'Покупка игры/книги',         icon: '🎮', cost: 1100 },
  { id: 'big',    name: 'Крупная покупка/поездка',    icon: '✈️', cost: 6000 },
];

// ===== Конфиг: ачивки =====
// Типы условий: anyQuestCount, questCount, heroLevel, allStatsLevel, streak, purchaseCount, careDays
const ACHIEVEMENTS = [
  { id: 'first-quest', icon: '👣', name: 'Первый шаг',          desc: 'Выполнить любой квест',               gold: 20,  condition: { type: 'anyQuestCount', count: 1 } },
  { id: 'quests-100',  icon: '💯', name: 'Сотня',               desc: 'Выполнить 100 квестов',               gold: 200, condition: { type: 'anyQuestCount', count: 100 } },
  { id: 'gym-10',      icon: '🏋️', name: 'Завсегдатай зала',    desc: '10 силовых тренировок',               gold: 100, condition: { type: 'questCount', questId: 'gym', count: 10 } },
  { id: 'read-30',     icon: '📖', name: 'Книжный червь',       desc: '30 раз квест «Чтение 30 мин»',        gold: 100, condition: { type: 'questCount', questId: 'read', count: 30 } },
  { id: 'sleep-7',     icon: '😴', name: 'Режим налажен',       desc: 'Сон 7+ часов 7 дней подряд',          gold: 100, condition: { type: 'streak', questId: 'sleep', days: 7 } },
  { id: 'sleep-30',    icon: '🌙', name: 'Мастер сна',          desc: 'Сон 7+ часов 30 дней подряд',         gold: 300, condition: { type: 'streak', questId: 'sleep', days: 30 } },
  { id: 'habit-66',    icon: '🔥', name: 'Привычка сформирована', desc: '66 дней подряд хоть один квест',    gold: 500, condition: { type: 'streak', days: 66 } },
  { id: 'hero-5',      icon: '⭐', name: 'Новичок',             desc: 'Герой 5 уровня',                      gold: 100, condition: { type: 'heroLevel', level: 5 } },
  { id: 'hero-10',     icon: '🌟', name: 'Ветеран',             desc: 'Герой 10 уровня',                     gold: 300, condition: { type: 'heroLevel', level: 10 } },
  { id: 'all-stats-5', icon: '⚖️', name: 'Разносторонний',      desc: 'Все характеристики 5 уровня',         gold: 300, condition: { type: 'allStatsLevel', level: 5 } },
  { id: 'first-buy',   icon: '🎁', name: 'Заслужил',            desc: 'Купить первую награду',               gold: 10,  condition: { type: 'purchaseCount', count: 1 } },
  // Уход: полные дни считаются накопительно, непрерывная серия не нужна
  { id: 'care-days-1',  icon: '🌱', name: 'Первый день заботы', desc: '1 полный день ухода',  gold: 10, condition: { type: 'careDays', count: 1 } },
  { id: 'care-days-3',  icon: '🌿', name: '3 дня заботы',       desc: '3 полных дня ухода',   gold: 15, condition: { type: 'careDays', count: 3 } },
  { id: 'care-days-7',  icon: '🍀', name: '7 дней заботы',      desc: '7 полных дней ухода',  gold: 25, condition: { type: 'careDays', count: 7 } },
  { id: 'care-days-14', icon: '🌳', name: '14 дней заботы',     desc: '14 полных дней ухода', gold: 40, condition: { type: 'careDays', count: 14 } },
  { id: 'care-days-30', icon: '🏵️', name: '30 дней заботы',     desc: '30 полных дней ухода', gold: 60, condition: { type: 'careDays', count: 30 } },
];

// ===== Баланс: история версий =====
// Каждая версия действует с даты from (локальная дата, с начала суток).
// Чтобы изменить баланс — ДОБАВЬТЕ новую версию в конец с сегодняшней датой.
// Старые версии не редактировать: по ним считается уже достигнутый прогресс.
// Кривая уровня: XP до следующего уровня = base · level^power
const BALANCE_HISTORY = [
  {
    from: '2026-01-01',
    hero: { base: 100, power: 1.5 },
    stat: { base: 50,  power: 1.3 },
    goldPerXp: 0.5,
  },
];

// Текущий баланс (последняя версия) — для новых действий и отображения
const BALANCE = BALANCE_HISTORY[BALANCE_HISTORY.length - 1];

const PERIOD_NAMES = { day: 'сегодня', week: 'на неделе' };
const DAY_MS = 24 * 60 * 60 * 1000;
const SUPABASE_URL = 'https://mlmhlgtyvbmgjvkhyemx.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_a_xjkzTNop7i98LecZ1k4w_ehi7qQka';