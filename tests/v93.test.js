/* v93: crecimiento automático a medio camino de la tasa base (4 %) y splits robustos a recompras. Sin datos personales. Uso: node tests/v93.test.js */
const assert = require('assert'); global.Val = require('../js/val.js'); const V = global.Val, L = require('../js/logic.js'), SEC = require('../scripts/datos_sec.js');
const near = (a, b, t, m) => assert(Math.abs(a - b) <= t, m + ': ' + a + ' vs ' + b), an = [2020, 2021, 2022, 2023, 2024, 2025], rep = v => an.map(() => v);
const ficha = g => ({ nombre: 'X', divisa: 'USD', anios: an.slice(), anio_base: 2025, precio: 20, hist: { ventas: an.map((a, i) => 1000 * Math.pow(1 + g, i)), ebit: an.map((a, i) => 200 * Math.pow(1 + g, i)), impuestos: an.map((a, i) => 40 * Math.pow(1 + g, i)), intereses: rep(0), da: rep(50), capex: rep(50), caja: rep(100), deuda: rep(100), acciones: rep(100), leases: rep(0), minoritarios: rep(0) } });
/* crecimiento: alto baja, nulo sube un poco, 4 % se queda igual */
[[0.20, 0.12], [0.04, 0.04], [0, 0.02], [-0.05, 0.02], [0.40, 0.145]].forEach(([h, g]) => { const D = V.defaults(ficha(h)); near(D.conservador.g, g, 1e-9, 'g con histórico ' + h); near(D.pesimista.g, g * 0.5, 1e-9, 'pesimista'); near(D.optimista.g, g * 1.5, 1e-9, 'optimista'); });
/* sin avisos rojos por el propio automático */
[0.2, 0.4, 0, -0.05, 0.01].forEach(h => { const f = ficha(h), D = V.defaults(f), a = V.realismo(f, D.conservador, 'conservador', V.actuales(f)).map(x => x.txt); assert(!a.some(t => /Crecimiento de ventas .* (por encima|muy por debajo)/.test(t)), h + ' → ' + a.join(' | ')); });
assert(V.realismo(ficha(0.2), V.defaults(ficha(0.2)).conservador, 'conservador', V.actuales(ficha(0.2))).some(x => /del 20,?\.?0 % histórico se parte a medio camino del 4 %/.test(x.txt)), 'se explica en la ficha');
assert(V.realismo(ficha(0.1), Object.assign({}, V.defaults(ficha(0.1)).conservador, { g: 0.2 }), 'conservador', V.actuales(ficha(0.1))).some(x => x.nivel === 'r' && /por encima/.test(x.txt)), 'lo exagerado a mano sigue avisando');
/* lo escrito a mano manda */
{ const f = ficha(0.2); f.escenarios = { conservador: { g: 0.18 } }; const d = L.normalizar({ fichas: { X: f }, ajustes: {}, precios: {} }), v = L.valoracion(d, 'X'), esp = g => V.proyectar(ficha(0.2), Object.assign({}, V.defaults(ficha(0.2)).conservador, { g })).cagr[5].ref; near(v.ref, esp(0.18), 1e-6, 'g a mano'); assert(esp(0.18) > esp(0.12) + 0.01); }
/* splits: con recompras después, partidos por la recompra del año, y fusiones que no son splits */
const inf = (a, v) => V.inferirSplits(a, a.map((_, i) => 2015 + i), 12, v), aj = (a, v) => V.accAjustadas({ acciones: a }, inf(a, v), a.map((_, i) => 2015 + i), 12).acc;
{ const a = aj([2700, 2600, 5000, 4600, 4200, 3700], [70, 74, 78, 82, 86, 90]); near(a[0], 5400, 1, 'Comcast: split 2:1 y luego recompras'); near(a[5], 3700, 0, 'el último no cambia'); }
near(aj([930, 6110, 5790], [170, 183, 234])[0], 6510, 1, 'Apple 7:1 que sale 6,6x'); near(aj([42.8, 479], [36, 52])[0], 428, 0.1, 'Broadcom 10:1 a la vez que compra VMware');
near(aj([203, 388], [12.2, 25.8])[0], 203, 0, 'fusión: las ventas se doblan, no es un split'); near(aj([96, 177], [4.4, 8.2])[0], 96, 0, 'Wabtec-GE: fusión');
near(aj([100, 100, 100], [1, 1, 1])[0], 100, 0, 'sin saltos'); assert.equal(inf([100, 183], null).length, 0, 'sin ventas no se arriesga');
/* «tal como se publicó»: manda la presentación más antigua aunque la etiqueta sea peor; una venta de 0 no cuenta */
{ const h = (val, filed) => ({ start: '2016-07-01', end: '2017-06-30', val, filed, form: '10-K' }), cf = { facts: { 'us-gaap': { SalesRevenueNet: { units: { USD: [h(90e9, '2017-08-01')] } }, RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: [h(96e9, '2018-08-01')] } }, Revenues: { units: { USD: [h(0, '2017-08-01')] } } } } };
  assert.deepEqual(SEC.publicado(cf).ventas, [['2016-07-01', '2017-06-30', 90000, '2017-08-01', '10-K']]); }
console.log('v93 ok');
