/* Restricciones económicas del motor (2-dic-2026): PER de salida justificado por el ROIC (McKinsey) con aviso «prima» solo si además supera
   1,5 veces el de hoy; EPV sin crecimiento (Greenwald); aviso de crecimiento comprado con acciones (> 5 %/año, sin splits; solo aviso: el backtest rechazó cambiar el crecimiento).
   Sin datos personales. Uso: node tests/restricciones.test.js */
const assert = require('assert'), fs = require('fs'), path = require('path');
global.window = global; const V = global.Val = require('../js/val.js'), L = global.Logic = require('../js/logic.js'); global.Store = { get: () => null };
eval(fs.readFileSync(path.join(__dirname, '../js/datos-web.js'), 'utf8').replace('const DatosWeb', 'global.DatosWeb'));
const clone = o => JSON.parse(JSON.stringify(o)), sc = f => Object.assign({}, V.defaults(f).conservador, (f.escenarios || {}).conservador || {});
/* 1 · ADBE con los múltiplos de su década de prima → aviso; con los normalizados → nada */
const adbe = Object.assign(DatosWeb.aFicha(JSON.parse(fs.readFileSync(path.join(__dirname, '../datos/ADBE.json'), 'utf8')), '2026-11-29'), { mes_cierre: 11, precio: 234.79, mult_hist: { per: 46.5, pfcf: 33, ev_ebitda: 35.7, ev_ebit: 40.7 } });
const j = V.perJustificado(adbe, sc(adbe)); assert(j && j.roic > 0.3 && j.per > 12 && j.per < 22, JSON.stringify(j));
const av = f => V.realismo(f, sc(f), 'conservador', V.actuales(f));
assert(av(adbe).some(x => x.cod === 'prima'), 'PER 46,5 frente a ~15 hoy y ~16 justificado');
const adbe2 = Object.assign(clone(adbe), { mult_hist: { per: 20, pfcf: 18, ev_ebitda: 15, ev_ebit: 17 } }); assert(!av(adbe2).some(x => x.cod === 'prima'), 'normalizados: sin aviso');
/* una empresa de calidad que ya cotiza a su múltiplo de siempre no avisa (aunque supere el justificado): no es una prima perdida */
const cara = Object.assign(clone(adbe), { precio: 700 }); assert(!av(cara).some(x => x.cod === 'prima'));
/* 2 · EPV: el negocio de hoy sin crecer */
const e = V.epv(adbe2, sc(adbe2)); assert(e.valor > 100 && e.valor < 300 && e.respaldo > 0.4 && e.respaldo < 1.2, JSON.stringify(e));
assert.equal(V.epv(Object.assign(clone(adbe2), { tipo: 'banco' }), sc(adbe2)), null, 'no aplica a financieras');
/* 3 · Crecimiento comprado con acciones: ventas +25 %/año con acciones +15 %/año → se proyecta lo que crece cada acción (más la dilución de la proyección) */
const an = [2020, 2021, 2022, 2023, 2024, 2025], base = acc => ({ nombre: 'X', divisa: 'USD', anios: an.slice(), anio_base: 2025, precio: 10, hist: { ventas: an.map((a, i) => 100 * Math.pow(1.25, i)), ebit: an.map((a, i) => 20 * Math.pow(1.25, i)), impuestos: an.map(() => 4), intereses: an.map(() => 1), da: an.map(() => 5), capex: an.map(() => 5), caja: an.map(() => 10), deuda: an.map(() => 10), acciones: acc } });
const comp = base(an.map((a, i) => 50 * Math.pow(1.15, i))), D = V.defaults(comp).conservador;
assert(D.g_acc && Math.abs(D.g_acc.gps - ((1.25 / 1.15) * 1.02 - 1)) < 1e-9, 'por acción: ' + JSON.stringify(D.g_acc));
assert(Math.abs(D.g - (0.25 + 0.04) / 2) < 1e-9 && Math.abs(D.g_hist - 0.25) < 1e-9, 'el automático es el histórico a medio camino del 4 % (v93), no el crecimiento por acción: ' + D.g); assert(av(comp).some(x => /Crecimiento comprado con acciones/.test(x.txt)), 'solo aviso');
/* splits (×4 en 2021 y ×10 en 2024, como NVIDIA): no son ampliaciones */
const spl = base([25, 100, 100, 100, 1000, 1000]); assert(!V.defaults(spl).conservador.g_acc, 'los splits no cuentan');
/* 3-5 % al año (compensación en acciones, acciones liberadas): tampoco */
assert(!V.defaults(base(an.map((a, i) => 50 * Math.pow(1.04, i)))).conservador.g_acc);
console.log('restricciones ok');
