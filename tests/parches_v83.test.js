/* v83: Adobe con mes de cierre (noviembre), múltiplos propios y supuestos prudentes (sustituye unos supuestos con un PER puesto por error), una sola vez.
   Sin datos personales. Uso: node tests/parches_v83.test.js */
const assert = require('assert'), fs = require('fs'), path = require('path');
global.window = global; global.Val = require('../js/val.js'); const L = require('../js/logic.js'); global.Logic = L; global.Store = { get: () => null };
eval(fs.readFileSync(path.join(__dirname, '../js/datos-web.js'), 'utf8').replace('const DatosWeb', 'global.DatosWeb'));
const clone = o => JSON.parse(JSON.stringify(o)), f0 = DatosWeb.aFicha(JSON.parse(fs.readFileSync(path.join(__dirname, '../datos/ADBE.json'), 'utf8')), '2026-11-29');
f0.escenarios = { conservador: { per: 466, g: 0.13 } };   // un PER «por error»
const d0 = L.normalizar(null); delete d0.ajustes.parches; d0.fichas.ADBE = f0;
const d = L.normalizar(clone(d0)), f = d.fichas.ADBE;
assert.equal(f.mes_cierre, 11); assert.equal(f.mult_hist_previo.mult.per, 46.5, 'medianas calculadas (v83), guardadas para volver'); assert.equal(f.mult_hist.per, 20, 'base normalizada (v84)'); assert.equal(Val.defaults(f).conservador.per, 20); assert(!('per' in f.escenarios.conservador), 'el PER «por error» desaparece'); assert.deepEqual(d.ajustes.copia_v83.escenarios, f0.escenarios, 'copia de lo anterior');
f.precio = 234.79; const r = Val.proyectar(f, Object.assign({}, Val.defaults(f).conservador, f.escenarios.conservador)); assert(r.cagr[5].ref > 0.1 && r.cagr[5].ref < 0.25, 'rentabilidad prudente: ' + r.cagr[5].ref);
const d2 = L.normalizar(clone(d)); assert.deepEqual(d2.fichas.ADBE, d.fichas.ADBE, 'una sola vez');
const m = clone(d0); m.fichas.ADBE.mult_hist_manual = { fecha: '2026-11-28' }; m.fichas.ADBE.mult_hist = { per: 25 }; assert.equal(L.normalizar(m).fichas.ADBE.mult_hist.per, 25, 'múltiplos a mano: no se tocan');
console.log('parches v83 ok');
/* v84: base normalizada en los múltiplos; los escenarios ya no llevan múltiplos (pesimista −30 %, optimista +25 %); vuelta a los calculados posible */
{
  const d0 = L.normalizar(null); delete d0.ajustes.parches; d0.fichas.ADBE = DatosWeb.aFicha(JSON.parse(fs.readFileSync(path.join(__dirname, '../datos/ADBE.json'), 'utf8')), '2026-11-29');
  const f = L.normalizar(d0).fichas.ADBE;
  assert.deepEqual(f.mult_hist, { per: 20, pfcf: 18, ev_ebitda: 15, ev_ebit: 17 }); assert.equal(f.mult_hist_previo.mult.per, 46.5, 'los calculados, para volver');
  assert(!('per' in f.escenarios.conservador) && f.escenarios.conservador.g === 0.09, 'crecimiento y margen siguen; múltiplos derivados');
  const D = Val.defaults(f); assert.equal(D.pesimista.per, 14); assert.equal(D.optimista.per, 25);
  console.log('parches v84 ok');
}
