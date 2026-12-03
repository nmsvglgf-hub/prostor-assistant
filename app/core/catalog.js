// Каталог разделов и ролей. Общий для интерфейса и ядра (server импортирует этот файл) —
// всё, что зависит от списка ролей или разделов, читает их отсюда.
// Новый раздел: строка в MODULES; свой экран — папка app/modules/<id>/index.js (у разделов сборки папки нет).
// Новая роль: строка в ROLES — центр управления, консоль и ядро подхватят её сами.

// Роли сотрудников:
//   title       — название в интерфейсе;
//   seesAll     — видит все разделы, галочками не настраивается;
//   ownerGrants — выдать роль может только владелец (не консоль разработчика и не регистрация списком);
//   legacy      — роль внутри сборки ПРОСТОРа, в виде которой роль открывает её разделы (см. legacyRole).
export const ROLES = {
  agent: { title: 'Агент', legacy: 'agent' },
  consultant: { title: 'Консультант', legacy: 'consultant' },
  rop: { title: 'РОП', legacy: 'rop' },
  developer: { title: 'Разработчик', legacy: 'rop', seesAll: true, ownerGrants: true }
};
export const ROLE_IDS = Object.keys(ROLES);
// Роли, которым разделы раздаются галочками в центре управления
export const ACCESS_ROLES = ROLE_IDS.filter((r) => !ROLES[r].seesAll);
export const roleTitle = (r) => ROLES[r]?.title || r;

// legacy — раздел из готовой сборки ПРОСТОРа (app/legacy): оболочка открывает его сама, отдельной папки не нужно.
//   Переписали раздел по-своему — уберите legacy и создайте папку app/modules/<id>/.
// group — блок меню, sub — подзаголовок внутри «Инструментов» (как в сборке).
export const MODULES = [
  { id: 'dashboard', title: 'Главная', group: 'main', legacy: 'dashboard' },
  { id: 'promo', title: 'Студия сторис 2.0', group: 'main', legacy: 'promo' },
  { id: 'stories', title: 'Студия сторис', group: 'main', legacy: 'stories' },
  { id: 'tours', title: 'Брокер-туры', group: 'main', legacy: 'tours' },
  { id: 'calculator', title: 'Ипотечный калькулятор', group: 'main', legacy: 'calculator' },
  { id: 'commission', title: 'КВ застройщиков', group: 'main', legacy: 'commission' },
  { id: 'dev-contacts', title: 'Контакты застройщиков', group: 'main', legacy: 'dev-contacts' },
  { id: 'stats', title: 'Статистика продаж', group: 'main', legacy: 'stats' },
  { id: 'deals', title: 'Подтверждённые сделки', group: 'main', legacy: 'deals' },
  { id: 'rental', title: 'Аналитика аренды', group: 'main', legacy: 'rental' },
  { id: 'duty', title: 'График дежурств', group: 'main', legacy: 'duty' },
  { id: 'erz', title: 'Рейтинг застройщиков', group: 'main', legacy: 'erz' },
  { id: 'karta', title: 'Карта новостроек', group: 'main', legacy: 'karta' },
  { id: 'brief', title: 'Бриф клиента', group: 'tools', sub: 'Работа', legacy: 'brief' },
  { id: 'process', title: 'Регламент и скрипт', group: 'tools', sub: 'База знаний компании', legacy: 'process' },
  { id: 'speech', title: 'Почему через ПРОСТОР', group: 'tools', sub: 'База знаний компании', legacy: 'speech' },
  { id: 'installments', title: 'Рассрочки', group: 'tools', sub: 'База знаний компании', legacy: 'installments' },
  { id: 'no-pv', title: 'Без ПВ', group: 'tools', sub: 'База знаний компании', legacy: 'no-pv' },
  { id: 'granel', title: 'Простор × Гранель', group: 'tools', sub: 'Застройщики', legacy: 'granel' },
  { id: 'consult-dash', title: 'Аналитика консультаций', group: 'tools', sub: 'Консультант', legacy: 'consult-dash' },
  { id: 'sources', title: 'Источники данных', group: 'tools', sub: 'Система', legacy: 'sources' },
  { id: 'dev-console', title: 'Консоль разработчика', group: 'system' }
];
export const MODULE_IDS = MODULES.map((m) => m.id);

// «Центр управления» в галочки не входит: доступ к нему только у владельцев (флаг owner), раздают его сами владельцы.
export const CONTROL_ID = 'control';
// Страницы вне каталога: профиль — каждому, кто вошёл; центр управления — только владельцам
export const PAGES = ['profile', CONTROL_ID];

// Стартовые галочки (до первых изменений в центре управления) повторяют, кому сборка ПРОСТОРа показывала раздел.
const AGENT = ['dashboard', 'promo', 'tours', 'dev-contacts', 'stats', 'deals', 'rental', 'duty', 'erz'];
export const DEFAULT_ACCESS = {
  agent: AGENT,
  consultant: [...AGENT, 'consult-dash'],
  rop: MODULES.filter((m) => m.legacy && m.id !== 'karta').map((m) => m.id)
};

// Какие разделы есть у каждой роли внутри сборки ПРОСТОРа (у неё свои роли). Нужны, чтобы открыть раздел
// в виде роли сотрудника или ближайшей роли ниже — и не показать агенту вид РОПа.
export const LEGACY_ROLES = {
  agent: AGENT,
  consultant: ['dashboard', 'consult-dash'],
  rop: MODULES.filter((m) => m.legacy && m.id !== 'karta').map((m) => m.id),
  dev: ['dashboard', 'karta', 'stories', 'calculator', 'commission', 'brief', 'process', 'speech', 'installments', 'no-pv', 'granel', 'consult-dash', 'sources']
};

// Файлы данных сборки и разделы, которые их загружают (найдено в коде сборки: карта, сделки и аренда читают сделки).
// Сервер отдаёт такой файл, только если у сотрудника открыт хотя бы один из этих разделов.
// Остальные данные лежат в общем файле index-*.js и закроются, когда раздел будет переписан своим модулем.
export const LEGACY_DATA = { deals: ['deals', 'rental', 'karta'], erz: ['erz'] };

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
