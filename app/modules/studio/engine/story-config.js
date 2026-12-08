// Конфиги генератора. Формат повторяет схему TrendAgent (fonts / templates / topics / texts),
// поэтому всё это можно отдавать JSON-ом с сервера и менять без релиза фронта.

// Фирменный стиль «Простор Недвижимость». Логотип закреплён: в редакторе его нельзя заменить,
// а data.agency.logo игнорируется.
export const BRAND = {
  name: 'Простор Недвижимость',
  logo: new URL('./assets/prostor-logo.png', import.meta.url).href,
  primary: '#0059A3', // синий
  accent: '#F7760B',  // оранжевый
  // Палитра сайта naprostore.ru — для шаблона «Простор» и интерфейса редактора
  site: { ink: '#012E45', blue: '#1879D4', orange: '#F89332', tint: '#DDEBF8', bg: '#F8F9FC' },
};

// Цвета фона, доступные в редакторе: только фирменные.
export const COLORS = [BRAND.primary, BRAND.accent];

// font_map: шрифт заголовков. accent_map: как выделяется слово в <i>. common_text_map: шрифт основного текста.
export const FONTS = {
  font_map: {
    Inter:     { title: 'Inter',      family: 'Inter',     weight: 600, bottom_space_em: 0.06 },
    InterBold: { title: 'Inter Bold', family: 'Inter',     weight: 700, bottom_space_em: 0.06 },
    Geologica: { title: 'Geologica',  family: 'Geologica', weight: 500, bottom_space_em: 0.06 },
    Onest:     { title: 'Onest',      family: 'Onest',     weight: 700, bottom_space_em: 0.06 },
    Literata:  { title: 'Literata',   family: 'Literata',  weight: 600, bottom_space_em: 0.16, style: 'italic' },
    Oswald:    { title: 'Oswald',     family: 'Oswald',    weight: 500, bottom_space_em: 0.14 },
    Lato:      { title: 'Lato (как на сайте)', family: 'Lato', weight: 700, bottom_space_em: 0.08 },
  },
  title_sizes: { h1: 36, h2: 34, h3: 32, h4: 30 },
  accent_map: {
    Inter:     { type: 'font', font: 'Literata' },
    InterBold: { type: 'font', font: 'Literata' },
    Geologica: { type: 'opacity', font: 'Geologica' },
    Onest:     { type: 'opacity', font: 'Onest' },
    Literata:  { type: 'opacity', font: 'Literata' },
    Oswald:    { type: 'opacity', font: 'Oswald' },
    Lato:      { type: 'color', font: 'Lato' }, // акцентное слово — фирменным синим, как ссылки на сайте
  },
  common_text_map: {
    Inter: 'Inter', InterBold: 'Inter', Geologica: 'Geologica', Onest: 'Onest', Literata: 'Inter', Oswald: 'Inter', Lato: 'Lato',
  },
};

// background: 'gradient' — фон рисуется из выбранного цвета; 'photo' — фоном идёт рендер объекта.
// text_background: 'solid' | 'glass'. list_icon_type: 'static' (цветные звёзды) | 'dynamic' (цвет текста).
export const TEMPLATES = [
  // Базовый фирменный шаблон в стиле naprostore.ru: светлый фон, белые карточки, синие акценты, оранжевая кнопка-пилюля, Lato.
  { name: 'Prostor', title: 'Простор', title_font: 'Lato', text_background: 'card', list_icon_type: 'static', background: 'flat', bases: { light: '#F8F9FC', dark: '#012E45' } },
  { name: 'Main',       title: 'Основной', title_font: 'InterBold', text_background: 'solid', list_icon_type: 'static',  background: 'gradient', colors: true },
  { name: 'Render',     title: 'Рендер',   title_font: 'InterBold', text_background: 'solid', list_icon_type: 'dynamic', background: 'photo' },
  { name: 'Illuminate', title: 'Стекло',   title_font: 'Onest',     text_background: 'glass', list_icon_type: 'static',  background: 'photo' },
  { name: 'Craft',      title: 'Крафт',    title_font: 'Geologica', text_background: 'solid', list_icon_type: 'dynamic', background: 'gradient', colors: true, bases: { dark: '#1c1917', light: '#f5f0e8' } },
];

export const TOPICS = {
  sales_start: { title: 'Старт продаж',             hint: 'Расскажите про старт продаж ЖК или корпуса',     slides: ['intro', 'about_block', 'advantages_block', 'block_apartments', 'outro'] },
  exclusive:   { title: 'Эксклюзивное предложение', hint: 'Покажите ценность и уникальные преимущества ЖК', slides: ['intro', 'about_block', 'advantages_block', 'exclusive_block', 'outro'] },
  discount:    { title: 'Акция',                    hint: 'Расскажите о специальных акциях в ЖК',           slides: ['intro', 'discount', 'about_block', 'advantages_block', 'outro'] },
  mortgage:    { title: 'Ипотека',                  hint: 'Объясните условия программы ипотеки в ЖК',       slides: ['intro', 'mortgage_block', 'about_block', 'advantages_block', 'outro'] },
  installment: { title: 'Рассрочка',                hint: 'Покажите удобные условия рассрочки в ЖК',        slides: ['intro', 'installment', 'about_block', 'advantages_block', 'outro'] },
};

export const TONES = { guide: 'Экспертный', insider: 'Мотивирующий', strategist: 'Рациональный' };

// Тексты: topic → tone → варианты. <i>слово</i> = акцент. Кнопка «Обновить тексты» листает варианты.
const v = (intro_title, intro_text, outro_title, outro_text, outro_cta) => ({ intro_title, intro_text, outro_title, outro_text, outro_cta });
export const TEXTS = {
  sales_start: {
    guide: [
      v('Открыт <i>старт</i> продаж в новом ЖК', 'Первые квартиры, планировки и условия уже можно изучить. Рассказываю, что важно знать.', 'Узнайте <i>условия</i> по квартирам в ЖК', 'Напишите мне — подберу варианты и пришлю актуальные цены.', 'Написать'),
      v('Новый проект <i>вышел</i> в продажу', 'На старте доступен лучший выбор планировок и этажей. Разберём детали вместе.', 'Получите <i>подборку</i> квартир на старте', 'Отправлю планировки и условия покупки в течение дня.', 'Подборка'),
    ],
    insider: [
      v('Старт продаж — <i>лучший</i> момент для покупки', 'Самые интересные лоты разбирают в первые недели. Успейте выбрать свой.', 'Забронируйте <i>свою</i> квартиру первым', 'Напишите мне сейчас — помогу закрепить подходящий вариант.', 'Забронировать'),
      v('Успейте на <i>старт</i> продаж', 'Цены на старте — самые выгодные за всё время проекта.', 'Не упустите <i>выгодные</i> лоты', 'Пишите — расскажу, какие квартиры ещё свободны.', 'Хочу узнать'),
    ],
    strategist: [
      v('Старт продаж: <i>цифры</i> и сроки', 'Сравните цены, сроки ввода и отделку, прежде чем принимать решение.', 'Запросите <i>расчёт</i> по квартире', 'Посчитаю итоговую стоимость и платежи под ваш бюджет.', 'Расчёт'),
      v('Входная <i>цена</i> на старте продаж', 'На ранней стадии стоимость метра обычно ниже, чем у готового дома.', 'Получите <i>сравнение</i> с соседними ЖК', 'Подготовлю сравнение цен и условий по району.', 'Сравнить'),
    ],
  },
  exclusive: {
    guide: [
      v('Проект, который <i>выделяется</i> среди других', 'Разбираю, чем этот ЖК отличается от соседей по району и классу.', 'Запросите <i>презентацию</i> проекта', 'Пришлю презентацию и отвечу на вопросы по ЖК.', 'Презентация'),
      v('<i>Редкий</i> формат для этого района', 'Архитектура, сервис и окружение, которые сложно найти рядом.', 'Узнайте <i>детали</i> по проекту', 'Расскажу о планировках и условиях покупки.', 'Узнать'),
    ],
    insider: [
      v('Дом, в котором <i>хочется</i> жить', 'Продуманные пространства и сервис уровня отеля — каждый день.', 'Посмотрите <i>квартиры</i> вживую', 'Организую показ в удобное для вас время.', 'На показ'),
      v('Здесь всё <i>по-другому</i>', 'Этот проект меняет представление о комфорте в городе.', 'Выберите <i>свою</i> квартиру', 'Напишите — подберу лучшие варианты под ваш запрос.', 'Подобрать'),
    ],
    strategist: [
      v('Почему этот ЖК <i>сохранит</i> ценность', 'Класс, локация и ограниченное предложение поддерживают цену в будущем.', 'Получите <i>аналитику</i> по проекту', 'Покажу динамику цен и сравнение с конкурентами.', 'Аналитика'),
      v('Эксклюзив: <i>факты</i> о проекте', 'Класс жилья, сроки, инфраструктура — всё в одной истории.', 'Запросите <i>расчёт</i> стоимости', 'Посчитаю платежи и итоговую стоимость.', 'Расчёт'),
    ],
  },
  discount: {
    guide: [
      v('В ЖК действует <i>акция</i>', 'Рассказываю об условиях и о том, какие квартиры в неё входят.', 'Уточните <i>условия</i> акции', 'Проверю, подходит ли акция под ваш вариант.', 'Уточнить'),
      v('<i>Специальные</i> условия на квартиры', 'Застройщик снизил цены на часть лотов. Подробности — в истории.', 'Узнайте <i>цену</i> со скидкой', 'Пришлю список квартир, участвующих в акции.', 'Список'),
    ],
    insider: [
      v('Скидка, которую <i>нельзя</i> пропустить', 'Акция ограничена по времени и количеству квартир.', 'Успейте <i>зафиксировать</i> цену', 'Напишите — помогу забронировать до конца акции.', 'Успеть'),
      v('Выгода <i>прямо</i> сейчас', 'Квартиры по акции разбирают быстро — посмотрите, что осталось.', 'Заберите <i>выгоду</i> себе', 'Расскажу, как воспользоваться предложением.', 'Хочу скидку'),
    ],
    strategist: [
      v('Акция: <i>считаем</i> выгоду', 'Сравниваю цену по акции с обычной стоимостью и рынком района.', 'Получите <i>расчёт</i> выгоды', 'Посчитаю реальную экономию для вашей квартиры.', 'Расчёт'),
      v('Сколько <i>можно</i> сэкономить', 'Разбираю условия акции на конкретных цифрах.', 'Запросите <i>сравнение</i> цен', 'Покажу цену до и после акции.', 'Сравнить'),
    ],
  },
  mortgage: {
    guide: [
      v('<i>Ипотека</i> в ЖК: что доступно', 'Рассказываю о программах банков и условиях застройщика.', 'Подберите <i>программу</i> ипотеки', 'Помогу выбрать банк и подать заявку.', 'Подобрать'),
      v('Как купить квартиру <i>в ипотеку</i>', 'Ставки, первоначальный взнос и сроки — коротко и по делу.', 'Узнайте <i>свой</i> платёж', 'Рассчитаю ежемесячный платёж под ваш бюджет.', 'Расчёт'),
    ],
    insider: [
      v('Своя квартира — <i>ближе</i>, чем кажется', 'С выгодной ипотекой платёж может быть сопоставим с арендой.', 'Начните <i>путь</i> к своей квартире', 'Напишите — подскажу, с чего начать.', 'Начать'),
      v('Ипотека на <i>выгодных</i> условиях', 'Застройщик и банки-партнёры предлагают специальные ставки.', 'Получите <i>одобрение</i> быстрее', 'Помогу собрать документы и подать заявку.', 'Хочу ипотеку'),
    ],
    strategist: [
      v('Ипотека: <i>цифры</i> и условия', 'Сравниваю ставки и переплату по разным программам.', 'Запросите <i>расчёт</i> ипотеки', 'Посчитаю платёж и переплату по нескольким банкам.', 'Расчёт'),
      v('Сколько <i>стоит</i> ипотека в ЖК', 'Ставка, взнос и срок — что влияет на итоговую сумму.', 'Получите <i>сравнение</i> программ', 'Подготовлю таблицу с условиями банков.', 'Сравнить'),
    ],
  },
  installment: {
    guide: [
      v('<i>Рассрочка</i> от застройщика', 'Рассказываю, как работает рассрочка и кому она подходит.', 'Узнайте <i>условия</i> рассрочки', 'Пришлю график платежей по выбранной квартире.', 'Узнать'),
      v('Покупка <i>без</i> ипотеки', 'Платите частями напрямую застройщику — без банка и процентов.', 'Получите <i>график</i> платежей', 'Рассчитаю платежи под ваш бюджет.', 'График'),
    ],
    insider: [
      v('Квартира <i>частями</i> — это просто', 'Начните с небольшого взноса и платите комфортно.', 'Зафиксируйте <i>цену</i> сегодня', 'Напишите — помогу оформить рассрочку.', 'Оформить'),
      v('Рассрочка <i>без</i> переплат', 'Удобный формат покупки для тех, кто не хочет брать ипотеку.', 'Начните <i>сейчас</i>', 'Расскажу, какие квартиры доступны в рассрочку.', 'Хочу узнать'),
    ],
    strategist: [
      v('Рассрочка: <i>считаем</i> платежи', 'Взнос, срок и удорожание — разбираю на цифрах.', 'Запросите <i>расчёт</i> рассрочки', 'Сравню рассрочку с ипотекой для вашего случая.', 'Расчёт'),
      v('Рассрочка или <i>ипотека</i>', 'Что выгоднее для вашей ситуации — показываю на примере.', 'Получите <i>сравнение</i>', 'Подготовлю расчёт обоих вариантов.', 'Сравнить'),
    ],
  },
};

// Параметры калькуляторов по умолчанию. Цена берётся из объекта (price_from), остальное правится в инспекторе.
export const CALC_DEFAULTS = {
  mortgage: { down: 20, rate: 6, years: 30 },
  installment: { down: 30, months: 24, markup: 0 },
  discount: { discount: 7 },
};

// Готовые шаблоны: тема истории + оформление + тон. Свои пресеты пользователь сохраняет из редактора.
export const PRESETS = [
  { id: 'prostor-day',   title: 'Простор · Фирменный',   topic: 'sales_start', template: 'Prostor', theme: 'light', color: BRAND.primary, font: 'Lato', tone: 'guide' },
  { id: 'prostor-navy',  title: 'Простор · Тёмно-синий', topic: 'mortgage',    template: 'Prostor', theme: 'dark',  color: BRAND.primary, font: 'Lato', tone: 'strategist' },
  { id: 'start-night',   title: 'Старт продаж · Ночь',  topic: 'sales_start', template: 'Main',       theme: 'dark',  color: BRAND.primary, font: 'InterBold', tone: 'guide' },
  { id: 'start-day',     title: 'Старт продаж · День',  topic: 'sales_start', template: 'Main',       theme: 'light', color: BRAND.accent,  font: 'InterBold', tone: 'insider' },
  { id: 'mortgage-calc', title: 'Ипотека · Расчёт',     topic: 'mortgage',    template: 'Illuminate', theme: 'dark',  color: BRAND.primary, font: 'Onest',     tone: 'strategist' },
  { id: 'install-glass', title: 'Рассрочка · Стекло',   topic: 'installment', template: 'Illuminate', theme: 'light', color: BRAND.primary, font: 'Onest',     tone: 'insider' },
  { id: 'discount-hot',  title: 'Акция · Огонь',        topic: 'discount',    template: 'Main',       theme: 'dark',  color: BRAND.accent,  font: 'InterBold', tone: 'insider' },
  { id: 'exclusive',     title: 'Эксклюзив · Рендер',   topic: 'exclusive',   template: 'Render',     theme: 'dark',  color: BRAND.primary, font: 'Inter',     tone: 'guide' },
  { id: 'craft-calm',    title: 'Крафт · Спокойный',    topic: 'sales_start', template: 'Craft',      theme: 'light', color: BRAND.primary, font: 'Geologica', tone: 'strategist' },
  { id: 'oswald-bold',   title: 'Акция · Плакат',       topic: 'discount',    template: 'Craft',      theme: 'dark',  color: BRAND.accent,  font: 'Oswald',    tone: 'insider' },
];
