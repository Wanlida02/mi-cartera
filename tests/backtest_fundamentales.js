/* v93: ¿acierta el motor las ventas y el EBIT por acción que se publicaron después? (objetivo menos ruidoso que la cotización)
   Error = |ln(real / previsto)| a 3 y 5 años; sesgo = mediana de ln(real / previsto) (negativo: el modelo se pasa de optimista).
   Protocolo (23-12-2026): el peso w de la tasa base se elige en DISEÑO (menor error de ventas y EBIT/acción) y se comprueba en validación y confirmación.
   Se adopta si baja el error en las dos y el IC de la rentabilidad no empeora de forma clara. Uso: node tests/backtest_fundamentales.js diseno|validacion|confirmacion */
const { V, B, M, CORTES, ctx, prever } = require('./backtest_v93.js'), { isN, mediana, media } = B, k = process.argv[2] || 'diseno', s = k === 'confirmacion' ? '_conf' : '';
const X = B.universo(V, M[k], CORTES, { cuentas: B.gz('cuentas' + s), precios: B.gz('precios' + s) }).filas.map(ctx), pc = v => (v == null ? '—' : (v * 100).toFixed(1) + '%').padStart(7);
const futuro = (x, h) => { const t = x.r.e.todas, i = t.findIndex(q => q.fin === x.u.fin), y = t[i + h]; if (!y || Math.abs(B.dias(x.u.fin, y.fin) / 365.25 - h) > 0.2) return null; return { ventas: y.ventas, ebit: y.ebit, acc: x.r.e.acc[i + h] }; };
X.forEach(x => { x.fu = { 3: futuro(x, 3), 5: futuro(x, 5) }; });
/* ELEGIDO en diseño: w = 50 % (en los dos sentidos). Fijado antes de mirar validación y confirmación. */
const W = [0, 0.25, 0.5, 0.75, 1], VAR = [['v92', null]].concat(W.slice(1).map(w => ['g: ' + w * 100 + ' % hacia el 4 %', sc => ({ g: (1 - w) * sc.g + w * 0.04 })])).concat([['g: solo baja, 50 % (si g > 4 %)', sc => ({ g: sc.g > 0.04 ? 0.5 * sc.g + 0.02 : sc.g })]]);
const base = X.map(x => ({ tk: x.r.tk, T: x.r.T, p: prever(x), r: x.r.r[3] }));
console.log(k, new Set(X.map(x => x.r.tk)).size, 'empresas');
VAR.forEach(([n, mod]) => {
  const o = {}; [3, 5].forEach(h => { const ev = [], ee = [], hi = []; X.forEach(x => { const q = x.fu[h]; if (!q) return; const p = V.proyectar(x.f, mod ? Object.assign({}, x.sc, mod(x.sc)) : x.sc).rows[h - 1]; if (q.ventas > 0 && p.ventas > 0) { const e = Math.log(q.ventas / p.ventas); ev.push(e); if (x.sc.g >= 0.12) hi.push(e); } if (q.ebit > 0 && q.acc > 0 && p.ebit > 0) ee.push(Math.log(q.ebit / q.acc / (p.ebit / p.acc))); }); o[h] = [mediana(ev.map(Math.abs)), mediana(ev), mediana(ee.map(Math.abs)), mediana(ee), mediana(hi), ev.length, media(ev.map(Math.abs)), media(ee.map(Math.abs))]; });
  const v = X.map((x, i) => Object.assign({}, base[i], { p: prever(x, mod) })), m = B.medir(v), c = mod ? B.comparar(base, v, 150) : null;
  console.log(n.padEnd(34), [3, 5].map(h => h + 'a: ventas err ' + pc(o[h][0]) + ' (media ' + pc(o[h][6]) + ') sesgo ' + pc(o[h][1]) + ' [g≥12 %: ' + pc(o[h][4]) + '] · EBIT/acc err ' + pc(o[h][2]) + ' (media ' + pc(o[h][7]) + ') sesgo ' + pc(o[h][3])).join(' | '), '| IC 3a', m.ic.toFixed(3), c ? 'Δ ' + c.dIC.toFixed(3) + ' [' + c.bajo.toFixed(3) + ',' + c.alto.toFixed(3) + ']' : '');
});
