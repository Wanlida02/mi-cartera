/* Calibración (v93): cuando el modelo automático prevé X, ¿qué rindió de verdad? Validación + confirmación (396 empresas; la de diseño se eligió hoy y exagera).
   Rentabilidad anual real a h años, con dividendos. Exceso = sobre la media de todas las empresas de la misma fecha. Uso: node tests/backtest_calibracion.js */
const { V, B, M, CORTES, ctx, prever } = require('./backtest_v93.js'), { isN, media, mediana } = B, pc = v => (v == null ? '—' : (v * 100).toFixed(1) + '%').padStart(7);
const X = [['validacion', ''], ['confirmacion', '_conf']].flatMap(([k, s]) => B.universo(V, M[k], CORTES, { cuentas: B.gz('cuentas' + s), precios: B.gz('precios' + s) }).filas.map(r => ({ tk: r.tk, T: r.T, p: prever(ctx(r)), rr: r.r })));
console.log(new Set(X.map(x => x.tk)).size, 'empresas');
[3, 5].forEach(h => {
  const v = X.map(x => ({ tk: x.tk, T: x.T, p: x.p, r: x.rr[h] })).filter(x => isN(x.p) && isN(x.r)), m = B.medir(v), mf = {}; B.porFecha(v).forEach(([T, a]) => { mf[T] = media(a.map(x => x.r)); });
  console.log('\n' + h + ' años · n ' + v.length + ' · IC ' + m.ic.toFixed(3) + ' · pendiente ' + m.pend.toFixed(3) + ' · previsto (mediana) ' + pc(mediana(v.map(x => x.p))) + ' · real (mediana) ' + pc(mediana(v.map(x => x.r))) + ' · real ≥15 %: ' + pc(v.filter(x => x.r >= 0.15).length / v.length));
  const fila = (n, a) => console.log(n.padEnd(12), 'n', String(a.length).padStart(5), '| previsto', pc(mediana(a.map(x => x.p))), '| real mediana', pc(mediana(a.map(x => x.r))), '| llegó al 15 %', pc(a.filter(x => x.r >= 0.15).length / a.length), '| perdió', pc(a.filter(x => x.r < 0).length / a.length), '| exceso', pc(media(a.filter(x => mf[x.T] != null).map(x => x.r - mf[x.T]))));
  [[-9, 0, '< 0 %'], [0, 0.05, '0-5 %'], [0.05, 0.1, '5-10 %'], [0.1, 0.15, '10-15 %'], [0.15, 0.2, '15-20 %'], [0.2, 9, '≥ 20 %']].forEach(([a, b, n]) => fila(n, v.filter(x => x.p >= a && x.p < b)));
  fila('≥ 15 %', v.filter(x => x.p >= 0.15)); fila('< 15 %', v.filter(x => x.p < 0.15));
});
