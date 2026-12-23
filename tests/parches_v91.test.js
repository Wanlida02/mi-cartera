/* v91 (auditoría externa): HCI/KINS al método financiero; VICI/CTRE como REIT (sin aviso de prima, CTRE al 1 %, dividendo en la TIR); UBER con múltiplos
   normalizados; OSCR con margen objetivo; el veredicto «Revisar» por prima también en la lista/informe; TIR exacta con dividendo. Sin datos personales.
   Uso: node tests/parches_v91.test.js */
const assert = require('assert'), fs = require('fs'), path = require('path');
global.window = global; const V = global.Val = require('../js/val.js'), L = global.Logic = require('../js/logic.js'); global.Store = { get: () => null };
eval(fs.readFileSync(path.join(__dirname, '../js/datos-web.js'), 'utf8').replace('const DatosWeb', 'global.DatosWeb'));
const sec = tk => DatosWeb.aFicha(JSON.parse(fs.readFileSync(path.join(__dirname, '../datos/' + tk + '.json'), 'utf8')), '2026-12-23'), clone = o => JSON.parse(JSON.stringify(o));
const PX = { HCI: 182, KINS: 21, VICI: 23.8, CTRE: 39.5, UBER: 61, OSCR: 26.4 };
const d0 = L.normalizar(null); delete d0.ajustes.parches;
Object.keys(PX).forEach(tk => { d0.fichas[tk] = Object.assign(sec(tk), { precio: PX[tk], fecha_precio: '2026-12-23' }); d0.precios[tk] = { precio: PX[tk], divisa: 'USD', fecha_precio: '2026-12-23' }; });
d0.fichas.VICI.escenarios = { conservador: { g: 0.035, t: 0.01, per: 14, pfcf: 14, ev_ebitda: 14, ev_ebit: 14 } };
const d = L.normalizar(clone(d0)), F = d.fichas, sc = (f, s) => Object.assign({}, V.defaults(f)[s || 'conservador'], (f.escenarios || {})[s || 'conservador'] || {});
/* aseguradoras: método financiero con resultado finito */
['HCI', 'KINS'].forEach(tk => { const f = F[tk]; assert.equal(f.tipo, 'seguro'); assert(Array.isArray(f.hist.ni) && f.hist.goodwill.every(x => x === 0 || x > 0));
  const v = L.valoracion(d, tk); assert(v && !v.error && isFinite(v.ref), tk + ': ' + JSON.stringify(v && (v.error || v.ref))); });
/* REIT */
assert(F.VICI.reit && F.CTRE.reit); assert.equal(F.CTRE.escenarios.conservador.t, 0.01); assert.equal(F.VICI.dividend_yield, 0.077);
assert.equal(V.perJustificado(F.VICI, sc(F.VICI)), null, 'sin PER justificado'); assert(!V.realismo(F.VICI, sc(F.VICI), 'conservador', V.actuales(F.VICI)).some(x => x.cod === 'prima'), 'sin aviso de prima');
/* UBER y OSCR */
assert.deepEqual(F.UBER.mult_hist, { per: 22, pfcf: 22, ev_ebitda: 16, ev_ebit: 18 }); assert(F.UBER.mult_hist_previo);
assert.equal(F.OSCR.metodo, 'margen_objetivo'); { const v = L.valoracion(d, 'OSCR'); assert(v && !v.error && v.ref != null, 'OSCR valorable: ' + JSON.stringify(v)); }
/* una sola vez; no toca lo verificado */
assert.deepEqual(L.normalizar(clone(d)).fichas, d.fichas);
{ const x = clone(d0); x.fichas.HCI.verificada = '2026-12-01'; assert(!L.normalizar(x).fichas.HCI.tipo, 'verificada: no se toca'); }
/* TIR exacta: con dividendo da menos que la suma lineal (P0 100 → 200 en 5 años, 5 $/año: 18,77 %, no 19,87 %) */
{ const f = clone(F.UBER); f.dividend_yield = 0.05; f.precio = 100; const r = { po: { 5: { ref: 200 } }, hor: { 5: 5 } };
  const D = 5; let lo = 0, hi = 1; const van = x => { let v = -100; for (let t = 1; t <= 5; t++) v += D / Math.pow(1 + x, t); return v + 200 / Math.pow(1 + x, 5); }; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; van(m) > 0 ? lo = m : hi = m; }
  assert(Math.abs(lo - 0.1877) < 0.0005, 'TIR de referencia ' + lo);
  const pe = V.precioEntrada(f, r, 0.15); let v = -pe; for (let t = 1; t <= 5; t++) v += D / Math.pow(1.15, t); v += 200 / Math.pow(1.15, 5); assert(Math.abs(v) < 1e-6, 'comprar al precio de entrada rinde exactamente el 15 %'); }
/* veredicto «Revisar» fuera de la ficha: ADBE con los múltiplos de su década de prima */
{ const x = L.normalizar(null); x.ajustes.parches = (x.ajustes.parches || []).concat(['v83-adbe', 'v84-adbe']); x.fichas.ADBE = Object.assign(sec('ADBE'), { mes_cierre: 11, precio: 205, fecha_precio: '2026-12-23', mult_hist: { per: 46.5, pfcf: 33, ev_ebitda: 35.7, ev_ebit: 40.7 } });
  const v = L.valoracion(x, 'ADBE'); assert(v.ref >= 0.15 && v.revisar && /prima/.test(v.avisoPrima), 'ADBE: ' + JSON.stringify([v.ref, v.revisar])); }
console.log('parches v91 ok');
