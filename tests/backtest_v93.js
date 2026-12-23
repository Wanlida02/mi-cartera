/* Backtest v93: ¿qué cambios del motor ORDENAN mejor las empresas? Uso: node tests/backtest_v93.js diseno|validacion [--h=3] [--solo=texto]
   Protocolo (fijado el 23-12-2026 antes de ver resultados):
   1. Hipótesis sacadas de la literatura (lista H), no de los datos. 2. Se eligen con la muestra de DISEÑO. 3. Lo elegido se mira UNA vez en VALIDACIÓN.
   4. Se adopta si en validación el IC a 3 años sube, el intervalo del 90 % (remuestreo por empresas) no es claramente negativo y no empeora a 5 años ni la pendiente. */
/* SELECCIÓN tras ver SOLO diseño (h = 1, 3 y 5): candidatas M2 y C1; M3 como referencia. Todo lo demás, descartado antes de abrir la validación. */
const ELEGIDAS = ['CONTROL', 'M2 ', 'C1 ', 'M3 '];
const V = require('../js/val.js'), B = require('./lib_backtest.js'), fs = require('fs'), path = require('path');
if (!process.argv.includes('--motor=v93')) V.EXP.gBase = 0;   // el estudio parte del motor v92; --motor=v93 mide el actual
const { isN, media, mediana } = B, M = JSON.parse(fs.readFileSync(path.join(B.DIR, 'muestras.json'), 'utf8')), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), last = a => a[a.length - 1];
const arg = (k, d) => { const x = process.argv.find(a => a.startsWith('--' + k + '=')); return x ? x.slice(k.length + 3) : d; };
const CORTES = []; for (let y = 2013; y <= 2025; y++) CORTES.push(y + '-03-31', y + '-09-30');
/* Previsión del motor: como en la app (múltiplos propios si los hay, dividendo incluido, escenario conservador). mod(sc, x) devuelve el escenario cambiado */
function ctx(r) {
  const f = JSON.parse(JSON.stringify(r.f)), mh = V.multiplosHistoricos(f, r.cierres, [], {}); if (mh && mh.valido) f.mult_hist = mh.mult;
  const u = last(r.crudas), dps = isN(u.dividendos) && u.acciones > 0 ? Math.abs(u.dividendos) / u.acciones : 0; f.dividend_yield = Math.min(0.15, dps / r.P0);
  return { r, f, mh: mh && mh.valido ? mh.mult : null, sc: V.defaults(f).conservador, a: V.actuales(f), u, h: f.hist, n: f.hist.ventas.length };
}
function prever(x, mod, fin) { const sc = mod ? Object.assign({}, x.sc, mod(x.sc, x) || {}) : x.sc, p = V.proyectar(x.f, sc); let v = p.cagr[5].ref; if (fin) v = fin(p, x, v, sc); return isN(v) ? clamp(v, -0.6, 0.8) : null; }
module.exports = { V, B, M, CORTES, ctx, prever, clamp, last, arg };
if (require.main !== module) return;
const DAT = { cuentas: B.gz('cuentas'), precios: B.gz('precios') }, quien = process.argv[2] === 'validacion' ? 'validacion' : 'diseno', H = +arg('h', 3);
const U = B.universo(V, M[quien], CORTES, DAT), X = U.filas.map(ctx);
/* ── Hipótesis ── */
const mult = (sc, k) => ({ per: sc.per * k, pfcf: sc.pfcf * k, ev_ebitda: sc.ev_ebitda * k, ev_ebit: sc.ev_ebit * k });
const mez = (hist, hoy, w) => (hoy > 0 && isN(hoy) ? Math.exp((1 - w) * Math.log(hist) + w * Math.log(clamp(hoy, hist / 4, hist * 4))) : hist);
const mezcla = w => (sc, x) => ({ per: mez(sc.per, x.a.per, w), pfcf: mez(sc.pfcf, x.a.pfcf, w), ev_ebitda: mez(sc.ev_ebitda, x.a.ev_ebitda, w), ev_ebit: mez(sc.ev_ebit, x.a.ev_ebit, w) });
const ancla = w => sc => ({ per: mez(sc.per, 16, w), pfcf: mez(sc.pfcf, 17, w), ev_ebitda: mez(sc.ev_ebitda, 10, w), ev_ebit: mez(sc.ev_ebit, 13, w) });
const encoge = (w, base) => sc => ({ g: (1 - w) * sc.g + w * base });
const m5 = (sc, x) => { const m = x.h.ventas.map((v, i) => (v > 0 && isN(x.h.ebit[i]) ? x.h.ebit[i] / v : null)).slice(-5).filter(isN); return m.length ? { m: media(m) } : {}; };
const junta = (...fs2) => (sc, x) => fs2.reduce((s, f) => Object.assign(s, f(Object.assign({}, sc, s), x)), {});
const HIP = [
  ['CONTROL todo ×1,2 (no debe «ganar»)', sc => mult(sc, 1.2)],
  /* Múltiplo de salida: ¿vuelve al suyo de siempre, al de hoy o al de todas? (Liu-Nissim-Thomas; Damodaran) */
  ['M1 múltiplo: 1/3 hoy + 2/3 histórico', mezcla(1 / 3)], ['M2 múltiplo: 1/2 hoy + 1/2 histórico', mezcla(0.5)], ['M3 múltiplo: el de hoy', mezcla(1)],
  ['M4 múltiplo: 1/3 hacia la media del mercado', ancla(1 / 3)], ['M5 múltiplo: 1/2 hacia la media del mercado', ancla(0.5)], ['M6 múltiplo: igual para todas (16/17/10/13)', ancla(1)],
  ['M7 tope: PER justificado por el ROIC (McKinsey)', (sc, x) => { const j = V.perJustificado(x.f, sc); return j && j.per > 0 && sc.per > j.per ? mult(sc, Math.max(0.5, j.per / sc.per)) : {}; }],
  ['C1 M2 + tope por ROIC', (sc, x) => { const s1 = mezcla(0.5)(sc, x), t = Object.assign({}, sc, s1), j = V.perJustificado(x.f, t); return j && j.per > 0 && t.per > j.per ? Object.assign(s1, mult(t, Math.max(0.5, j.per / t.per))) : s1; }],
  ['C2 M2 + crecimiento 1/2 hacia el 4 %', junta(mezcla(0.5), encoge(0.5, 0.04))], ['C3 M2 + margen de 5 años', junta(mezcla(0.5), m5)],
  ['C4 M2 + P/FCF y EV/EBITDA (sin PER)', mezcla(0.5), p => (p.cagr[5].pfcf + p.cagr[5].ev_ebitda) / 2],
  /* Crecimiento: tasas base (Mauboussin; Chan-Karceski-Lakonishok) */
  ['G1 crecimiento: 1/2 hacia el 4 %', encoge(0.5, 0.04)], ['G2 crecimiento: 4 % para todas', encoge(1, 0.04)], ['G3 crecimiento: tope 12 %', sc => ({ g: Math.min(sc.g, 0.12) })],
  /* Margen: normalizar a 5 años (Graham-Dodd; Greenwald) en vez del menor entre 3 años y el último */
  ['N1 margen: media de 5 años', m5],
  /* Referencia (Gray-Vogel; Loughran-Wellman: EV/EBITDA y EV/EBIT ordenan mejor que el PER) */
  ['R1 referencia: solo EV/EBITDA', null, p => p.cagr[5].ev_ebitda], ['R2 referencia: EV/EBIT', null, p => p.cagr[5].ev_ebit], ['R3 referencia: solo PER', null, p => p.cagr[5].per], ['R4 referencia: solo P/FCF', null, p => p.cagr[5].pfcf],
  ['R5 referencia: mediana de los cuatro', null, p => mediana([p.cagr[5].per, p.cagr[5].pfcf, p.cagr[5].ev_ebitda, p.cagr[5].ev_ebit])],
  ['R6 referencia: media de los cuatro', null, p => { const a = [p.cagr[5].per, p.cagr[5].pfcf, p.cagr[5].ev_ebitda, p.cagr[5].ev_ebit].filter(isN); return a.length === 4 ? media(a) : null; }]
];
/* ── Señales sueltas (no son previsiones: solo se mira si ordenan) ── */
const rat = (a, b) => (isN(a) && b > 0 ? a / b : null), ant = (x, k, j) => { const c = x.r.crudas; return c.length > j ? c[c.length - 1 - j][k] : null; };
const SEN = [
  ['EBIT/EV (Greenblatt)', x => rat(x.a.ebit, x.a.ev)], ['EBITDA/EV', x => rat(x.a.ebitda, x.a.ev)], ['Beneficio/precio (1/PER)', x => rat(x.a.ni, x.a.cap)], ['FCF/capitalización', x => rat(x.a.fcf, x.a.cap)],
  ['ROIC', x => V.roicMedio(x.f)], ['Beneficio bruto/activos (Novy-Marx)', x => { const u = x.u, b = isN(u.bruto) ? u.bruto : isN(u.coste) ? u.ventas - u.coste : null; return rat(b, u.activos); }],
  ['− crecimiento del activo (Cooper)', x => { const a = x.u.activos, b = ant(x, 'activos', 1); return a > 0 && b > 0 ? -(a / b - 1) : null; }],
  ['− emisión neta de acciones 1 año', x => { const a = x.h.acciones; const p = a[x.n - 2], q = a[x.n - 1]; return p > 0 && q > 0 ? -Math.log(q / p) : null; }],
  ['− emisión neta de acciones 3 años', x => { const a = x.h.acciones; const p = a[x.n - 4], q = a[x.n - 1]; return p > 0 && q > 0 ? -Math.log(q / p) : null; }],
  ['− devengos (Sloan)', x => (isN(x.u.ni_reportado) && isN(x.u.fco) ? -rat(x.u.ni_reportado - x.u.fco, x.u.activos) : null)],
  ['crecimiento de ventas 5 años', x => x.sc.g], ['margen EBIT', x => rat(last(x.h.ebit), last(x.h.ventas))],
  ['múltiplo histórico / hoy (EV/EBIT)', x => (x.mh && x.a.ev_ebit > 0 ? x.mh.ev_ebit / x.a.ev_ebit : null)],
  ['momentum 12-1', x => { const k = Object.keys(x.r.cierres).sort(), a = x.r.cierres[k[k.length - 2]], b = x.r.cierres[k[k.length - 13]]; return a > 0 && b > 0 ? a / b - 1 : null; }],
  ['deuda neta/EBITDA (−)', x => (isN(x.a.nd_ebitda) ? -x.a.nd_ebitda : null)]
];
const filas = fn => X.map(x => ({ tk: x.r.tk, T: x.r.T, p: fn(x), r: x.r.r[H] }));
/* «Compra»: exceso medio de rentabilidad (sobre la media de su fecha) de las que la previsión pone en el 15 % o más; y del tercio más alto dentro de su fecha */
const compra = v => { let e = [], t = 0; B.porFecha(v).forEach(([, a]) => { const m = media(a.map(x => x.r)); t += a.length; a.forEach(x => { if (x.p >= 0.15) e.push(x.r - m); }); }); return { exc: media(e), pct: e.length / t }; };
const f2 = v => (v == null ? '  —  ' : (v >= 0 ? ' ' : '') + v.toFixed(3)), pc = v => (v == null ? '—' : (v * 100).toFixed(1).padStart(5) + '%'), solo = arg('solo', '');
const base = filas(x => prever(x)), mb = B.medir(base);
console.log(`${quien} · ${new Set(X.map(x => x.r.tk)).size} empresas · ${mb.n} filas en ${mb.fechas} fechas · horizonte ${H} años`);
console.log('BASE (v92)'.padEnd(48), 'IC', f2(mb.ic), 'fechas+', mb.icPos + '/' + mb.fechas, 'pend', f2(mb.pend), 'tercil', pc(mb.tercil), 'err', pc(mb.errC), '| compra', pc(compra(base).exc), '(' + pc(compra(base).pct) + ' de filas)');
console.log('\nHipótesis sobre el motor');
HIP.filter(h => (quien === 'validacion' ? ELEGIDAS.some(e => h[0].startsWith(e)) : h[0].includes(solo))).forEach(([n, mod, fin]) => { const v = filas(x => prever(x, mod, fin)), m = B.medir(v), c = B.comparar(base, v, 200); console.log(n.padEnd(48), 'IC', f2(m.ic), 'fechas+', String(m.icPos).padStart(2) + '/' + m.fechas, 'pend', f2(m.pend), 'tercil', pc(m.tercil), 'err', pc(m.errC), '| ΔIC', f2(c.dIC), '[' + f2(c.bajo) + ',' + f2(c.alto) + ']', 'compra', pc(compra(v).exc), '(' + pc(compra(v).pct) + ')'); });
console.log('\nSeñales sueltas');
SEN.filter(h => h[0].includes(solo)).forEach(([n, fn]) => { const m = B.medir(filas(fn)); console.log(n.padEnd(48), 'IC', f2(m.ic), 'fechas+', String(m.icPos).padStart(2) + '/' + m.fechas, 'tercil', pc(m.tercil), 'n', m.n); });
