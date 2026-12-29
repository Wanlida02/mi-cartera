/* Repaso de lo que falta: rellena solo casillas vacías, comprueba que es la misma empresa y la misma definición, y aplica correcciones sin versión nueva. Cifras inventadas. */
const assert = require('assert'), L = require('../js/logic.js'), R = require('../js/repaso.js');
const ficha = (o, h) => Object.assign({ ticker: 'ZZZ', nombre: 'Zeta Corp', divisa: 'USD', anio_base: 2025, anios: [2022, 2023, 2024, 2025], conf: { deuda: 'A' }, notas: [],
  hist: Object.assign({ ventas: [100, 110, 120, 130], ebit: [20, 22, 24, 26], ni_reportado: [10, 11, 12, 13], acciones: [5, 5, 5, 5], intereses: [1, 1, 1, 1], impuestos: [3, 3, 3, 3], da: [4, 4, 4, 4], capex: [5, 5, 5, 5], caja: [9, 9, 9, 9], deuda: [30, null, 32, 33] }, h) }, o);
const datos = f => { const d = L.normalizar({ posiciones: [], fichas: { ZZZ: f } }); d.ajustes.parches = d.ajustes.parches || []; return d; };
const sec = h => ({ ZZZ: { divisa: 'USD', fuente: 'SEC EDGAR', anios: [2021, 2022, 2023, 2024, 2025], hist: Object.assign({ ventas: [90, 100, 110, 120, 130], ni_reportado: [9, 10, 11, 12, 13], deuda: [29, 30, 31, 32, 33], fco: [11, 12, 13, 14, 15], ebit: [1, 1, 1, 1, 1] }, h) } });
{ // rellena huecos, no pisa nada, deja una sola nota y no repite trabajo
  const d = datos(ficha()), r = R.todo(d, sec()), f = d.fichas.ZZZ;
  assert.deepEqual(f.hist.deuda, [30, 31, 32, 33]); assert.deepEqual(f.hist.fco, [12, 13, 14, 15]); assert.deepEqual(f.hist.ebit, [20, 22, 24, 26]); assert.equal(r.casillas, 5);
  assert.equal(f.conf.deuda, 'P'); assert.equal(R.todo(d, sec()).casillas, 0);
  R.todo(d, sec({ sbc: [1, 1, 1, 1, 1] })); assert.equal(f.notas.filter(x => /^Repaso automático/.test(x)).length, 1); assert(/deuda 2023/.test(f.notas.join()) && /pagos en acciones 2022–2025/.test(f.notas.join()));
}
{ // otra definición de deuda, otra moneda u otra empresa: no se toca
  let d = datos(ficha()); R.todo(d, sec({ deuda: [50, 60, 61, 62, 63] })); assert.equal(d.fichas.ZZZ.hist.deuda[1], null);
  d = datos(ficha({ divisa: 'EUR' })); assert.equal(R.todo(d, sec()).casillas, 0);
  d = datos(ficha()); assert.equal(R.todo(d, sec({ ventas: [9, 200, 300, 400, 500] })).casillas, 0);
  d = datos(ficha()); R.todo(d, sec({ bpa: [2, 20, 20, 20, 20] })); assert(!d.fichas.ZZZ.hist.bpa, 'BPA de antes de un split no entra');
}
{ // cifras de los informes, con su asterisco, aunque la empresa ya no esté en cartera
  const d = datos(ficha()); d.informes = { generado: 'x', empresas: [{ nombre: 'Zeta', carpeta: 'Zeta annual report', documentos: [], datos: { divisa: 'USD', anios: [2024, 2025], metricas: { 'Ventas': [120, 130], 'Beneficio neto': [12, 13], 'Dividendos pagados': [2, 3] }, notas: { 'Dividendos pagados': '2025: solo en un informe' } } }] };
  R.todo(d, {}); const f = d.fichas.ZZZ; assert.deepEqual(f.hist.dividendos, [null, null, 2, 3]); assert.equal(f.conf.dividendos, 'E'); assert(/\* dividendos: 2025: solo en un informe/.test(f.notas.join()));
}
{ // correcciones que llegan por Drive: una vez, con copia, sin tocar fichas verificadas, y esperan a que la ficha exista
  const c = [{ id: 'c1', tk: 'ZZZ', fecha: '2026-12-29', pisa: { caja: { 2025: 12 } }, pone: { deuda: { 2023: 31, 2024: 99 } }, ficha: { mes_cierre: 9, hist: 1 }, fuente: 'informe', nota: 'Caja.' }, { id: 'c2', tk: 'NOP', pone: {} }];
  const d = datos(ficha()); d.informes = { generado: 'x', empresas: [], correcciones: c }; assert.deepEqual(R.todo(d, {}).correcciones, ['c1']); const f = d.fichas.ZZZ;
  assert.equal(f.hist.caja[3], 12); assert.deepEqual(f.hist.deuda, [30, 31, 32, 33]); assert.equal(f.mes_cierre, 9); assert(/2026-12-29 · Caja\./.test(f.notas.join())); assert.equal(d.ajustes.copia_correcciones.ZZZ.hist.caja[3], 9);
  f.hist.caja[3] = 7; assert.deepEqual(R.todo(d, {}).correcciones, []); assert.equal(f.hist.caja[3], 7, 'lo que edites después se respeta');
  const v = datos(ficha({ verificada: '2026-12-01' })); v.informes = d.informes; R.todo(v, {}); assert.equal(v.fichas.ZZZ.hist.caja[3], 9);
}
{ const d = datos(ficha()); assert.deepEqual(R.pendiente(d), { ZZZ: { deuda: [2023] } }); }
console.log('repaso ok');
