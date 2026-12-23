/* Piezas del backtest (v93): reconstruye lo que se sabía en cada fecha (cuentas tal como se publicaron y cierres hasta ese día), monta la ficha como la app
   y calcula lo que pasó después (precio + dividendos). Medidas que no premian el optimismo general:
   · IC: correlación de rangos, DENTRO de cada fecha, entre la rentabilidad prevista y la real (¿ordena bien las empresas?);
   · pendiente: cuánto de la diferencia prevista entre dos empresas se cumple de verdad (1 = todo, 0 = nada), también dentro de cada fecha;
   · error centrado: tras quitar a cada fecha su media (si no, gana quien suma optimismo en un mercado que ha subido). */
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const RAIZ = path.join(__dirname, '..'), DIR = path.join(__dirname, 'datos_backtest'), DAY = 864e5;
const gz = n => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(DIR, n + '.json.gz')))), dias = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY, addDias = (f, n) => new Date(Date.parse(f) + n * DAY).toISOString().slice(0, 10);
const isN = v => typeof v === 'number' && isFinite(v), media = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const cuantil = (a, q) => { const x = a.filter(isN).sort((p, r) => p - r); if (!x.length) return null; const i = (x.length - 1) * q, l = Math.floor(i); return x[l] + (x[Math.min(l + 1, x.length - 1)] - x[l]) * (i - l); }, mediana = a => cuantil(a, 0.5);
const rangos = a => { const o = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]), r = Array(a.length); for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let k = i; k < j; k++) r[o[k][1]] = (i + j - 1) / 2; i = j; } return r; };
const pearson = (x, y) => { const mx = media(x), my = media(y); let c = 0, sx = 0, sy = 0; for (let i = 0; i < x.length; i++) { c += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) ** 2; sy += (y[i] - my) ** 2; } return sx > 0 && sy > 0 ? c / Math.sqrt(sx * sy) : null; };
const spearman = (x, y) => pearson(rangos(x), rangos(y));
const SALDO = new Set(['caja', 'inv_cp', 'deuda_lp', 'deuda_cp', 'goodwill', 'equity', 'activos', 'activo_c', 'pasivo_c', 'pasivo']);
/* Ejercicios completos presentados (con su propio 10-K, sin comparativas posteriores) antes de T */
function anuales(lin, T) {
  const res = {};
  Object.keys(lin).forEach(k => { for (const [s, e, v, filed, form] of lin[k] || []) { if (filed > T || !/^10-K/.test(form) || dias(e, filed) > 150) continue; if (!SALDO.has(k)) { const n = dias(s, e); if (n < 340 || n > 380) continue; } (res[e] = res[e] || {})[k] = v; } });
  return Object.keys(res).sort().filter(e => isN(res[e].ventas)).map(e => Object.assign({ fin: e }, res[e]));
}
const anioDe = fin => +fin.slice(0, 4) - (+fin.slice(5, 7) <= 2 ? 1 : 0);
/* Ficha como la de la app. Lo que falta en una línea queda en null (la app no valora si falta lo crítico) */
function aFicha(filas, precio, extra) {
  const g = (k, d) => filas.map(x => (isN(x[k]) ? x[k] : d === undefined ? null : d)), s2 = (a, b) => filas.map(x => (isN(x[a]) || isN(x[b]) ? (x[a] || 0) + (x[b] || 0) : null)), an = filas.map(x => anioDe(x.fin));
  const deuda = s2('deuda_lp', 'deuda_cp');
  const f = { divisa: 'USD', anios: an, anio_base: an[an.length - 1], mes_cierre: +filas[filas.length - 1].fin.slice(5, 7), precio, conf: {}, hist: { ventas: g('ventas'), ebit: g('ebit'), ni_reportado: g('ni_reportado'), da: g('da'), impuestos: g('impuestos'), intereses: g('intereses', 0), acciones: g('acciones'), capex: g('capex').map(x => (isN(x) ? Math.abs(x) : x)), fco: g('fco'), sbc: g('sbc'),
    caja: s2('caja', 'inv_cp'), deuda: deuda.some(isN) ? deuda.map(x => (isN(x) ? x : 0)) : deuda.map(() => 0), equity: g('equity'), goodwill: g('goodwill', 0), minoritarios: filas.map(x => (isN(x.ni_total) && isN(x.ni_dominante) ? x.ni_total - x.ni_dominante : 0)), leases: an.map(() => 0), leases_deuda: an.map(() => 0) } };
  return Object.assign(f, extra || {});
}
/* Rentabilidad anual real de T a T+h años: cierre mensual más próximo + dividendos por acción pagados (total de cada ejercicio / acciones, prorrateado) */
function real(e, T, h, P0) {
  const f = addDias(T, Math.round(h * 365.25)), m = f.slice(0, 7), ks = e.meses; if (m > ks[ks.length - 1]) return null; const P1 = e.cierres[m]; if (!(P1 > 0)) return null;
  let D = 0; e.todas.forEach((x, i) => { if (!isN(x.dividendos) || !(e.acc[i] > 0)) return; const ini = addDias(x.fin, -365), sol = Math.max(0, Math.min(Date.parse(x.fin), Date.parse(f)) - Math.max(Date.parse(ini), Date.parse(T))) / DAY; D += Math.abs(x.dividendos) / e.acc[i] * sol / 365; });
  return Math.pow((P1 + D) / P0, 1 / h) - 1;
}
/* Arreglos de los datos crudos: acciones presentadas en miles o en unidades sueltas (x1000) y EBIT = antes de impuestos + intereses si no se publica */
function limpiar(lin) {
  const L = Object.assign({}, lin), ref = mediana((lin.acciones || []).map(h => h[2]).filter(x => x > 0));
  L.acciones = (lin.acciones || []).filter(h => h[2] > 0).map(h => { let v = h[2]; if (v > 0 && ref > 0) { while (v / ref > 200) v /= 1000; while (v / ref < 0.005) v *= 1000; } return [h[0], h[1], v, h[3], h[4]]; });
  if (new Set((lin.ebit || []).filter(h => h[0] && dias(h[0], h[1]) > 340).map(h => h[1])).size < 5 && (lin.antes_imp || []).length) {
    const int = new Map((lin.intereses || []).map(h => [h[0] + h[1], h[2]])); L.ebit = lin.antes_imp.map(h => [h[0], h[1], h[2] + Math.abs(int.get(h[0] + h[1]) || 0), h[3], h[4]]); L.ebitDerivado = [];
  }
  const completa = (k, de) => { const ya = new Set((L[k] || []).map(h => h[0] + '|' + h[1])); L[k] = (L[k] || []).concat(de.filter(h => !ya.has(h[0] + '|' + h[1]))); };
  const am = new Map((lin.amort || []).map(h => [h[0] + '|' + h[1], h[2]])); if ((lin.depre || []).length) completa('da', lin.depre.map(h => [h[0], h[1], h[2] + (am.get(h[0] + '|' + h[1]) || 0), h[3], h[4]]));
  if ((lin.acc2 || []).length) completa('acciones', lin.acc2.filter(h => h[2] > 0 && (!ref || (h[2] / ref < 200 && h[2] / ref > 0.005))));
  return L;
}
/* Universo: una fila por empresa y fecha de corte */
function universo(V, tks, cortes, datos) {
  const C = datos.cuentas.empresas, P = datos.precios.empresas, filas = [], fuera = {};
  tks.forEach(tk => {
    const p = P[tk]; if (!C[tk] || !p) { fuera[tk] = !C[tk] ? 'sin cuentas' : 'sin precios'; return; } const c = { lineas: limpiar(C[tk].lineas) };
    const todas = anuales(c.lineas, '2099-01-01'); if (todas.length < 5) { fuera[tk] = 'pocos ejercicios'; return; }
    if (todas.filter(x => isN(x.ebit)).length < 5) { fuera[tk] = 'sin EBIT'; return; }
    /* acciones en la escala de hoy (los cierres están ajustados por splits). El último 10-Q cuenta como un ejercicio más: recoge splits posteriores al último 10-K (Booking 25:1) */
    const fin0 = todas[todas.length - 1].fin, q = (c.lineas.acciones || []).filter(h => h[1] > fin0 && h[2] > 0).sort((x, y) => (x[1] + x[3]).localeCompare(y[1] + y[3])).pop(), tq = q ? todas.concat([{ fin: addDias(fin0, 365), acciones: q[2], ventas: todas[todas.length - 1].ventas }]) : todas;
    const an = tq.map(x => anioDe(x.fin)), mes = +fin0.slice(5, 7), ac = tq.map(x => (isN(x.acciones) ? x.acciones : null)), sp = p.splits && p.splits.length ? p.splits : V.inferirSplits(ac, an, mes, tq.map(x => x.ventas));
    const acc = V.accAjustadas({ acciones: ac }, sp, an, mes).acc.slice(0, todas.length), e = { cierres: p.cierres, meses: Object.keys(p.cierres).sort(), todas, acc };
    cortes.forEach(T => {
      const P0 = p.cierres[T.slice(0, 7)]; if (!(P0 > 0)) return; const v = anuales(c.lineas, T); if (v.length < 4) return; const u = v[v.length - 1]; if (dias(u.fin, T) > 460) return;
      const fs2 = v.map(x => { const i = todas.findIndex(y => y.fin === x.fin); return Object.assign({}, x, { acciones: i >= 0 ? acc[i] : x.acciones }); });
      const cierres = {}; e.meses.forEach(m => { if (m <= T.slice(0, 7)) cierres[m] = p.cierres[m]; });
      const ff = fs2.slice(-10), f = aFicha(ff, P0); if (['ventas', 'ebit', 'da', 'impuestos', 'acciones', 'capex', 'caja'].some(k => !isN(f.hist[k][ff.length - 1]))) return;
      const r = {}; [1, 2, 3, 5].forEach(h => { r[h] = real(e, T, h, P0); });
      filas.push({ tk, T, P0, f, cierres, crudas: ff, r, e });
    });
  });
  return { filas, fuera };
}
/* ── Medidas ── preds: [{tk,T,p,r}] */
function porFecha(rs) { const g = {}; rs.forEach(x => { if (isN(x.p) && isN(x.r)) (g[x.T] = g[x.T] || []).push(x); }); return Object.keys(g).sort().map(T => [T, g[T]]).filter(([, a]) => a.length >= 15); }
function medir(rs) {
  const F = porFecha(rs), ic = F.map(([, a]) => spearman(a.map(x => x.p), a.map(x => x.r))); let sxy = 0, sxx = 0, ec = [], ter = [];
  F.forEach(([, a]) => { const mp = media(a.map(x => x.p)), mr = media(a.map(x => x.r)); a.forEach(x => { sxy += (x.p - mp) * (x.r - mr); sxx += (x.p - mp) ** 2; ec.push(Math.abs((x.p - mp) - (x.r - mr))); }); const o = a.slice().sort((x, y) => y.p - x.p), n = Math.floor(o.length / 3); ter.push(media(o.slice(0, n).map(x => x.r)) - media(o.slice(-n).map(x => x.r))); });
  return { fechas: F.length, n: F.reduce((s, [, a]) => s + a.length, 0), ic: media(ic), icPos: ic.filter(x => x > 0).length, pend: sxy / sxx, errC: mediana(ec), tercil: media(ter), porFecha: F.map(([T], i) => [T, ic[i], ter[i]]) };
}
/* Diferencia de IC entre dos variantes en las MISMAS filas, con intervalo por remuestreo de empresas (una empresa entera entra o sale) */
function comparar(a, b, N, semilla) {
  let s = semilla || 7; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }, k = x => x.tk + x.T, mb = new Map(b.map(x => [k(x), x])), A = [], B = [];
  a.forEach(x => { const y = mb.get(k(x)); if (y && isN(x.p) && isN(y.p) && isN(x.r)) { A.push(x); B.push(y); } });
  const d0 = medir(B).ic - medir(A).ic, tks = [...new Set(A.map(x => x.tk))], idx = {}; A.forEach((x, i) => (idx[x.tk] = idx[x.tk] || []).push(i)); const D = [];
  for (let i = 0; i < (N || 300); i++) { const a2 = [], b2 = []; for (let j = 0; j < tks.length; j++) idx[tks[Math.floor(rnd() * tks.length)]].forEach(q => { a2.push(A[q]); b2.push(B[q]); }); D.push(medir(b2).ic - medir(a2).ic); }
  return { n: A.length, dIC: d0, bajo: cuantil(D, 0.05), alto: cuantil(D, 0.95), pMejor: D.filter(x => x > 0).length / D.length };
}
module.exports = { gz, dias, addDias, isN, media, mediana, cuantil, spearman, pearson, rangos, anuales, aFicha, real, universo, medir, comparar, porFecha, anioDe, limpiar, DIR, RAIZ };
