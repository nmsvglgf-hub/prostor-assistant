// Расчёты линейки и площади — чистые функции (тест: server/test/karta.test.js). Точки — [долгота, широта].
const EARTH_R = 6371008.8;
// Средний темп взрослого пешехода — 5 км/ч (12 минут на километр)
const WALK_KMH = 5;
function rad(d) { return d * Math.PI / 180; }
// Расстояние по поверхности Земли, метры (гаверсинус)
function geoDist([lo1, la1], [lo2, la2]) {
  const a = Math.sin(rad(la2 - la1) / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(rad(lo2 - lo1) / 2) ** 2;
  return 2 * EARTH_R * Math.asin(Math.sqrt(a));
}
// Длина ломаной: на каждой точке — сколько пройдено от начала
function pathLens(pts) { let s = 0; return pts.map((p, i) => (s += i ? geoDist(pts[i - 1], p) : 0)); }
// Площадь многоугольника на сфере, м² (сферический избыток по Chamberlain — Duquette); контур замыкается сам
function geoArea(pts) {
  if (pts.length < 3) return 0;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [lo1, la1] = pts[i], [lo2, la2] = pts[(i + 1) % pts.length];
    s += rad(lo2 - lo1) * (2 + Math.sin(rad(la1)) + Math.sin(rad(la2)));
  }
  return Math.abs(s * EARTH_R * EARTH_R / 2);
}
function nf(v, d) { return v.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function fmtDist(m) { return m < 1000 ? Math.round(m) + ' м' : nf(m / 1000, m < 10000 ? 2 : 1) + ' км'; }
function fmtWalk(m) {
  const min = Math.max(1, Math.round(m / 1000 / WALK_KMH * 60));
  return min < 60 ? min + ' мин' : Math.floor(min / 60) + ' ч' + (min % 60 ? ' ' + (min % 60) + ' мин' : '');
}
function fmtHa(m2) { const ha = m2 / 1e4; return nf(ha, ha < 10 ? 2 : ha < 1000 ? 1 : 0) + ' га'; }
