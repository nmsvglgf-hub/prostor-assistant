// Расчёт для клиента в фирменном стиле ПРОСТОРа → PDF-файл без сторонних библиотек:
// вёрстка A4 в скрытом iframe → картинка через SVG foreignObject → страницы JPEG → PDF → скачивание.
// Данные приходят уже отформатированными из index.js; здесь только вёрстка.
import { esc } from '../../core/ui.js';

const LOGO = '/legacy/assets/logo-CWH-um2M.png'; // тот же логотип, что в меню оболочки
const FONTS = '/assets/fonts/inter-cyrillic-';

const W = 794, H = 1123, M = 45; // A4 в CSS-пикселях и поля страницы (12 мм)
const CSS = (font) => `
${[400, 600, 700].map((w) => `@font-face{font-family:Inter;font-weight:${w};src:url(${font[w]}) format("woff2")}`).join('\n')}
*{box-sizing:border-box}
html{--blue:#0058a3;--blue2:#0078ad;--orange:#fe7101;--dark:#102d42;--light:#ebf5fa;--muted:#5b6f80;--line:#dbe6ee}
html,body{background:#fff}
body{margin:0;width:${W}px;padding:0 ${M}px;font:400 10pt/1.45 Inter,Arial,sans-serif;color:var(--dark);font-variant-numeric:tabular-nums}
.head{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:10px;border-bottom:3px solid var(--orange)}
.head img{height:44px;width:auto}
.head__meta{text-align:right;color:var(--muted);font-size:9pt}
.head__meta b{display:block;color:var(--dark);font-size:13pt;letter-spacing:-.01em}
.hero{margin-top:16px;padding:20px 24px;border-radius:14px;color:#fff;background:linear-gradient(120deg,var(--dark) 0%,var(--blue) 70%,var(--blue2) 100%);position:relative;overflow:hidden}
.hero::after{content:'';position:absolute;right:-60px;top:-60px;width:220px;height:220px;border-radius:50%;border:22px solid rgba(254,113,1,.85);border-left-color:transparent;border-bottom-color:transparent;transform:rotate(20deg)}
.hero__label{font-size:9.5pt;opacity:.8;text-transform:uppercase;letter-spacing:.08em}
.hero__pay{display:block;font-size:30pt;font-weight:700;letter-spacing:-.02em;line-height:1.15;margin:4px 0 6px}
.hero__sub{display:block;font-size:9.5pt;opacity:.9}
.grid{display:grid;grid-template-columns:1fr;gap:14px;margin-top:14px}
.card{border:1px solid var(--line);border-radius:12px;padding:14px 16px;break-inside:avoid}
h2{margin:0 0 8px;font-size:10pt;text-transform:uppercase;letter-spacing:.08em;color:var(--blue)}
.kv{display:grid;grid-template-columns:repeat(3,1fr);gap:10px 18px}
.kv div{border-top:1px solid var(--line);padding-top:6px}
.kv span{display:block;color:var(--muted);font-size:8.5pt}
.kv b{display:block;font-weight:600;font-size:10.5pt}
.stats{display:flex;gap:10px;margin-top:14px}
.stat{flex:1;background:var(--light);border-radius:12px;padding:12px 14px;break-inside:avoid}
.stat span{display:block;color:var(--muted);font-size:8.5pt}
.stat b{display:block;font-size:13pt;margin-top:2px;white-space:nowrap}
.stat small{display:block;color:var(--muted);font-size:8pt;margin-top:2px}
.bar{display:flex;height:12px;border-radius:6px;overflow:hidden;margin:10px 0 8px}
.bar i{display:block;background:var(--blue)}.bar i+i{background:var(--orange)}
.legend{display:flex;justify-content:space-between;gap:8px;font-size:9pt;white-space:nowrap}
.legend em{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:6px;background:var(--blue)}
.legend span+span em{background:var(--orange)}
.plan{margin-top:14px}
table{width:100%;border-collapse:collapse;font-size:8.5pt}
th{background:var(--dark);color:#fff;font-weight:600;padding:6px 8px;text-align:right}
th:first-child{text-align:left;border-radius:6px 0 0 0}th:last-child{border-radius:0 6px 0 0}
td{padding:5px 8px;text-align:right;border-bottom:1px solid var(--line);white-space:nowrap}
td:first-child{text-align:left;font-weight:600}
tr:nth-child(even) td{background:#f6fafc}
thead{display:table-header-group}tr{break-inside:avoid}
.agent{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-top:14px;padding:12px 16px;border-radius:12px;border-left:4px solid var(--orange);background:var(--light);break-inside:avoid}
.agent b{display:block;font-size:11pt}
.agent span{color:var(--muted);font-size:9pt}
.agent__contacts{text-align:right;font-weight:600}
.foot{margin-top:12px;color:var(--muted);font-size:7.5pt}
`;

const dl = (rows) => `<div class="kv">${rows.map(([k, v]) => `<div><span>${esc(k)}</span><b>${esc(v)}</b></div>`).join('')}</div>`;

export function reportHtml(d, logo = LOGO, font = { 400: `${FONTS}400-normal.woff2`, 600: `${FONTS}600-normal.woff2`, 700: `${FONTS}700-normal.woff2` }) {
  const cols = d.cols;
  const th = ['Год', 'Платежи', 'Основной долг', 'Проценты', ...(cols.issued ? ['Выдан транш'] : []), ...(cols.extra ? ['Досрочно'] : []), 'Остаток'];
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(d.title)}</title><style>${CSS(font)}</style></head><body>
  <header class="head"><img src="${logo}" alt="ПРОСТОР недвижимость"><div class="head__meta"><b>Расчёт ипотеки</b>${esc(d.date)}</div></header>
  <section class="hero"><span class="hero__label">${esc(d.payLabel)}</span><b class="hero__pay">${esc(d.payment)}</b>
    ${d.subs.map((x) => `<span class="hero__sub">${esc(x)}</span>`).join('')}</section>
  <div class="grid">
    <section class="card"><h2>Условия</h2>${dl(d.params)}</section>
    <section class="card"><h2>Из чего состоят выплаты</h2>${dl(d.money)}
      <div class="bar" role="img" aria-label="Основной долг ${esc(d.debtPct)}, проценты ${esc(d.intPct)}"><i style="width:${d.debtShare * 100}%"></i><i style="flex:1"></i></div>
      <div class="legend"><span><em></em>Основной долг ${esc(d.debtPct)}</span><span><em></em>Проценты ${esc(d.intPct)}</span></div></section>
  </div>
  <div class="stats">${d.stats.map(([k, v, n]) => `<div class="stat"><span>${esc(k)}</span><b>${esc(v)}</b>${n ? `<small>${esc(n)}</small>` : ''}</div>`).join('')}</div>
  ${d.agent ? `<section class="agent"><div><span>Ваш специалист · ПРОСТОР недвижимость</span><b>${esc(d.agent.name)}</b></div><div class="agent__contacts">${[d.agent.phone, d.agent.email].filter(Boolean).map(esc).join('<br>')}</div></section>` : ''}
  <section class="plan"><h2>График погашения по годам</h2><table><thead><tr>${th.map((x) => `<th>${x}</th>`).join('')}</tr></thead>
    <tbody>${d.years.map((y) => `<tr><td>${esc(y.year)}</td><td>${esc(y.payment)}</td><td>${esc(y.principal)}</td><td>${esc(y.interest)}</td>${cols.issued ? `<td>${esc(y.issued)}</td>` : ''}${cols.extra ? `<td>${esc(y.extra)}</td>` : ''}<td>${esc(y.balance)}</td></tr>`).join('')}</tbody></table></section>
  <p class="foot">Расчёт предварительный и не является офертой: ставку, сумму и одобрение определяет банк. Проценты за месяц — остаток долга × годовая ставка / 12.</p>
  </body></html>`;
}

const dataUrl = async (url) => {
  const blob = await (await fetch(url)).blob();
  return new Promise((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = fail; r.readAsDataURL(blob); });
};
const loadImage = (src) => new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fail; i.src = src; });

// Где можно резать страницу: под каждым блоком и строкой графика — так строки не рвутся пополам
function cuts(doc, total) {
  const ys = [...doc.querySelectorAll('body>*, .grid>*, .stat, tbody tr:nth-child(n+4)')] // график не начинаем огрызком в 1–3 строки
   .map((e) => Math.ceil(e.getBoundingClientRect().bottom + 6));
  const head = doc.querySelector('thead').getBoundingClientRect(), table = doc.querySelector('table').getBoundingClientRect();
  const pages = [];
  for (let top = 0; top < total;) {
    const inTable = top > head.bottom && top < table.bottom, room = H - 2 * M - (inTable ? head.height : 0);
    const fit = ys.filter((y) => y > top + 40 && y <= top + room);
    const end = top + room >= total ? total : fit.length ? Math.max(...fit) : top + room; // нет удобного места — режем по краю листа
    pages.push({ top, end, inTable });
    top = end;
  }
  return { pages, head: { y: head.top, h: head.height } };
}

// Минимальный PDF: на каждой странице одна JPEG-картинка во весь лист
function pdf(jpegs) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let size = 0;
  const put = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, body, stream) => { offsets[n] = size; put(`${n} 0 obj\n${body}\n`); if (stream) { put('stream\n'); put(stream); put('\nendstream\n'); } put('endobj\n'); };
  const n = jpegs.length, kids = jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`);
  jpegs.forEach(({ bytes, w, h }, i) => {
    const p = 3 + i * 3, draw = enc.encode('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q');
    obj(p, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${p + 2} 0 R >> >> /Contents ${p + 1} 0 R >>`);
    obj(p + 1, `<< /Length ${draw.length} >>`, draw);
    obj(p + 2, `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>`, bytes);
  });
  const xref = size, count = 3 + n * 3;
  put(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}

export async function downloadReport(d) {
  const [logo, f4, f6, f7] = await Promise.all([LOGO, ...[400, 600, 700].map((w) => `${FONTS}${w}-normal.woff2`)].map(dataUrl));
  const html = reportHtml(d, logo, { 400: f4, 600: f6, 700: f7 });
  // Вёрстка в невидимом iframe шириной A4: измеряем высоту и места разрезов
  const frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${W}px;height:${H}px;border:0`;
  document.body.append(frame);
  try {
    const doc = frame.contentDocument;
    doc.open(); doc.write(html); doc.close();
    await doc.fonts.ready; await Promise.all([...doc.images].map((i) => i.decode().catch(() => {})));
    const total = Math.ceil(doc.documentElement.scrollHeight), plan = cuts(doc, total);
    const xhtml = new XMLSerializer().serializeToString(doc.documentElement);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${total}"><foreignObject width="100%" height="100%">${xhtml}</foreignObject></svg>`;
    const full = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    const k = 2, pages = plan.pages.length; // k — плотность: 2 пикселя на CSS-пиксель, ≈190 dpi
    const jpegs = [];
    for (const [i, pg] of plan.pages.entries()) {
      const c = Object.assign(document.createElement('canvas'), { width: W * k, height: H * k }), g = c.getContext('2d');
      g.scale(k, k); g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      let y = M;
      if (pg.inTable) { g.drawImage(full, 0, plan.head.y, W, plan.head.h, 0, y, W, plan.head.h); y += plan.head.h; } // шапка графика на каждой странице
      g.drawImage(full, 0, pg.top, W, pg.end - pg.top, 0, y, W, pg.end - pg.top);
      g.font = '400 10px Inter, Arial, sans-serif'; g.fillStyle = '#5b6f80'; g.textAlign = 'right';
      g.fillText(`ПРОСТОР недвижимость · стр. ${i + 1} из ${pages}`, W - M, H - M / 2);
      const bytes = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9))).arrayBuffer());
      jpegs.push({ bytes, w: c.width, h: c.height });
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(pdf(jpegs)), download: `${d.title}.pdf` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  } finally {
    frame.remove();
  }
}
