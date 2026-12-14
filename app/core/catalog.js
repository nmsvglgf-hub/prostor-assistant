// Каталог разделов и ролей. Общий для интерфейса и ядра (server импортирует этот файл) —
// всё, что зависит от списка ролей или разделов, читает их отсюда.
// Новый раздел: строка в MODULES; свой экран — папка app/modules/<id>/index.js (у разделов сборки папки нет).
// Роли живут в базе (таблица roles): владельцы добавляют, переименовывают, закрепляют и удаляют их в центре управления.
// ROLES ниже — стартовый набор для новой базы; «Разработчик» (seesAll) — только здесь, в базу не попадает и не удаляется.

// Роли сотрудников:
//   title       — название в интерфейсе;
//   seesAll     — видит все разделы, галочками не настраивается;
//   ownerGrants — выдать роль может только владелец (не консоль разработчика и не регистрация списком);
//   legacy      — роль внутри сборки ПРОСТОРа, в виде которой роль открывает её разделы (см. legacyRole).
export const ROLES = {
  agent: { title: 'Агент', legacy: 'agent' },
  consultant: { title: 'Консультант', legacy: 'consultant' },
  rop: { title: 'РОП', legacy: 'rop' },
  aup: { title: 'АУП', legacy: 'agent' }, // административно-управленческий персонал
  fixer: { title: 'Фиксатор', legacy: 'agent' }, // фиксирует клиентов у застройщиков по заявкам агентов
  developer: { title: 'Разработчик', legacy: 'rop', seesAll: true, ownerGrants: true }
};
export const ROLE_IDS = Object.keys(ROLES);
// Роли, которым разделы раздаются галочками в центре управления
export const ACCESS_ROLES = ROLE_IDS.filter((r) => !ROLES[r].seesAll);
export const roleTitle = (r) => ROLES[r]?.title || r;

// legacy — раздел из готовой сборки ПРОСТОРа (app/legacy): оболочка открывает его сама, отдельной папки не нужно.
//   Переписали раздел по-своему — уберите legacy и создайте папку app/modules/<id>/.
// group — блок меню, sub — подзаголовок внутри «Инструментов» (как в сборке).
// group: 'control' — вкладка центра управления: в меню её нет, открывает только владелец (см. OWNER_ONLY).
// hidden — раздел убран из меню и с главной, но открывается по прямому адресу и раздаётся галочками как обычно.
export const MODULES = [
  { id: 'dashboard', title: 'Главная', group: 'main' }, // свой раздел: app/modules/dashboard (сводка дня по галочкам доступа)
  { id: 'studio', title: 'Студия сторис', group: 'main' }, // свой раздел: app/modules/studio (обе студии в одной)
  // Прототипы студии: заменены Студией сторис (studio), из меню убраны (решение владельца 2026-12-11)
  { id: 'promo', title: 'Студия сторис прот. 2', group: 'main', legacy: 'promo', hidden: true },
  { id: 'stories', title: 'Студия сторис прот. 1', group: 'main', legacy: 'stories', hidden: true },
  { id: 'tours', title: 'Брокер-туры', group: 'main' },
  // Фиксация клиента у застройщика: fixation — отправить заявку и видеть свои; fixation-desk — фиксатор, видит все и отвечает
  { id: 'fixation', title: 'Фиксация клиентов', group: 'main' },
  { id: 'fixation-desk', title: 'Заявки на фиксацию', group: 'main' },
  { id: 'calculator', title: 'Ипотечный калькулятор', group: 'main' }, // свой раздел: app/modules/calculator (расчёт — core/mortgage.js)
  { id: 'commission', title: 'КВ застройщиков', group: 'main' }, // свой раздел: app/modules/commission (цифры — server/kv.csv, контакты — лист менеджеров)
  { id: 'dev-contacts', title: 'Контакты застройщиков', group: 'main', legacy: 'dev-contacts' },
  { id: 'stats', title: 'Статистика продаж', group: 'main', legacy: 'stats' },
  { id: 'deals', title: 'Подтверждённые сделки', group: 'main', legacy: 'deals' },
  { id: 'rental', title: 'Аналитика аренды', group: 'main', legacy: 'rental' },
  { id: 'duty', title: 'График дежурств', group: 'main', legacy: 'duty' },
  { id: 'erz', title: 'Рейтинг застройщиков', group: 'main' }, // свой раздел: app/modules/erz (срезы ЕРЗ — server/src/erz-sync.js)
  { id: 'karta', title: 'Карта новостроек', group: 'main' }, // свой раздел: app/modules/karta (MapLibre)
  { id: 'brief', title: 'Бриф клиента', group: 'tools', sub: 'Работа', legacy: 'brief' },
  { id: 'installments', title: 'Рассрочки', group: 'tools', sub: 'База знаний компании', legacy: 'installments' },
  { id: 'no-pv', title: 'Без ПВ', group: 'tools', sub: 'База знаний компании', legacy: 'no-pv' },
  { id: 'consult-dash', title: 'Аналитика консультаций', group: 'tools', sub: 'Консультант' }, // свой раздел: app/modules/consult-dash (дашборд расшифровывает сервер)
  { id: 'sources', title: 'Источники данных', group: 'control', legacy: 'sources' },
  { id: 'dev-feeds', title: 'Фиды от застройщиков', group: 'control' }, // свой раздел: app/modules/dev-feeds (ссылки на фиды → квартиры на карте)
  { id: 'fixation-control', title: 'Настройка фиксации', group: 'control' }, // кто отправляет заявки и кто фиксирует (те же галочки ролей)
  { id: 'dev-console', title: 'Консоль разработчика', group: 'system' }
];
export const MODULE_IDS = MODULES.map((m) => m.id);
// Вкладки центра управления: только владельцам, галочками ролей не раздаются
export const OWNER_ONLY = MODULES.filter((m) => m.group === 'control').map((m) => m.id);
// Вкладки в шапке центра управления: сам центр и разделы группы 'control'
export const CONTROL_TABS = [{ id: 'control', title: 'Доступ и роли' }, ...MODULES.filter((m) => m.group === 'control')];
// Разделы сборки, убранные из ассистента (решение владельца 2026-12-08): ссылки на них внутри сборки не открываются
export const REMOVED_LEGACY = ['process', 'speech', 'granel'];

// Виды уведомлений, которые сотрудник может выключить в личном кабинете. Уведомления 'account' (роль, пароль) выключить нельзя.
export const NOTIFY_KINDS = [
  { id: 'fixation', title: 'Фиксация клиентов', hint: 'Ответы фиксатора, сроки уникальности, новые заявки' },
  { id: 'tours', title: 'Брокер-туры', hint: 'Новые туры, переносы и отмены, место в списке' },
  { id: 'access', title: 'Разделы', hint: 'Вам открыли новый раздел ассистента' }
];

// Этапы сделки после фиксации клиента — по порядку; lost (отказ) последним и в воронку не входит
export const DEAL_STAGES = [
  { id: 'show', title: 'Показ' }, { id: 'booking', title: 'Бронь' }, { id: 'contract', title: 'Договор (ДДУ)' },
  { id: 'registered', title: 'Регистрация' }, { id: 'paid', title: 'КВ получена' }, { id: 'lost', title: 'Отказ' }
];

// «Центр управления» в галочки не входит: доступ к нему только у владельцев (флаг owner), раздают его сами владельцы.
export const CONTROL_ID = 'control';
// Страницы вне каталога: профиль — каждому, кто вошёл; центр управления — только владельцам
// Личный кабинет (cabinet) — тоже каждому: свои цифры, уведомления и их настройки
export const PAGES = ['profile', 'cabinet', CONTROL_ID];

// Стартовые галочки (до первых изменений в центре управления) повторяют, кому сборка ПРОСТОРа показывала раздел.
const AGENT = ['dashboard', 'studio', 'promo', 'tours', 'dev-contacts', 'stats', 'deals', 'rental', 'duty', 'erz'];
export const DEFAULT_ACCESS = {
  agent: [...AGENT, 'karta', 'fixation'], // карта новостроек агентам — решение владельца 2026-12-09
  consultant: [...AGENT, 'consult-dash', 'fixation'],
  rop: [...MODULES.filter((m) => m.legacy && m.group !== 'control').map((m) => m.id), 'calculator', 'erz', 'commission', 'consult-dash', 'fixation'], // калькулятор, рейтинг, КВ и консультации были у РОПа разделами сборки
  aup: ['dashboard', 'tours'],
  fixer: ['dashboard', 'fixation-desk']
};

// Какие разделы есть у каждой роли внутри сборки ПРОСТОРа (у неё свои роли). Нужны, чтобы открыть раздел
// в виде роли сотрудника или ближайшей роли ниже — и не показать агенту вид РОПа.
export const LEGACY_ROLES = {
  agent: AGENT,
  consultant: ['dashboard', 'consult-dash'],
  rop: MODULES.filter((m) => m.legacy).map((m) => m.id),
  dev: ['dashboard', 'stories', 'calculator', 'commission', 'brief', 'installments', 'no-pv', 'consult-dash', 'sources']
};

// Файлы данных сборки и разделы, которые их загружают (найдено в коде сборки: сделки и аренда читают сделки;
// rewards — вознаграждения застройщиков, его открывает только «КВ застройщиков», проверено в браузере 2026-12-09).
// Сервер отдаёт такой файл, только если у сотрудника открыт хотя бы один из этих разделов.
// Остальные данные лежат в общем файле index-*.js и закроются, когда раздел будет переписан своим модулем.
// erz: [] — рейтинг теперь свой раздел (app/modules/erz), старый файл сборки не нужен никому и закрыт
export const LEGACY_DATA = { deals: ['deals', 'rental'], erz: [], rewards: ['commission'] };

// Внутри сборки есть свои роли (pa.role в localStorage) с паролем и своим набором разделов.
// Допуск решает наше ядро; роль сборки выбираем так, чтобы показать вид не выше уровня сотрудника:
// его роль, если в ней есть раздел, иначе ближайшая ниже, и только если ниже нет — ближайшая выше
// (так бывает, когда центр управления открыл раздел уровню, для которого в сборке его не было).
const ORDER = ['agent', 'consultant', 'rop', 'dev'];
export function legacyRole(id, role) {
  const i = ORDER.indexOf(ROLES[role]?.legacy || 'agent');
  const tryOrder = [...ORDER.slice(0, i + 1).reverse(), ...ORDER.slice(i + 1)];
  return tryOrder.find((r) => LEGACY_ROLES[r].includes(id)) || 'rop';
}
