/* Regla de calidad (v93) — fijada el 23-12-2026 DESPUÉS de ver la validación y ANTES de bajar la muestra de confirmación.
   Puntos 0-6: ROIC medio 3 años, margen EBIT y variación de acciones en 3 años (recompras), 0/1/2 según los terciles de la muestra de VALIDACIÓN (cortes fijos, como los usaría la app).
   Se adopta si en CONFIRMACIÓN, a 3 años: el IC es positivo y su intervalo del 90 % (remuestreo por empresas) no toca el 0, y a 5 años también es positivo.
   Uso: node tests/backtest_calidad.js */
const { V, B, M, CORTES, ctx, prever } = require('./backtest_v93.js'), { isN, media, cuantil } = B;
const med3 = x => { const a = x.h.acciones, p = a[x.n - 4], q = a[x.n - 1]; return p > 0 && q > 0 ? Math.log(q / p) / 3 : null; };
const partes = x => [V.roicMedio(x.f), x.h.ventas[x.n - 1] > 0 ? x.h.ebit[x.n - 1] / x.h.ventas[x.n - 1] : null, isN(med3(x)) ? -med3(x) : null];
const carga = s => ({ cuentas: B.gz('cuentas' + s), precios: B.gz('precios' + s) }), X = (tks, d) => B.universo(V, tks, CORTES, d).filas.map(ctx);
const D1 = carga(''), val = X(M.validacion, D1), P = val.map(partes), CORTE = [0, 1, 2].map(i => [cuantil(P.map(p => p[i]), 1 / 3), cuantil(P.map(p => p[i]), 2 / 3)]);
const puntos = x => { const p = partes(x); return p.every(isN) ? p.reduce((s, v, i) => s + (v >= CORTE[i][1] ? 2 : v >= CORTE[i][0] ? 1 : 0), 0) : null; };
const f3 = v => (v == null ? '—' : (v >= 0 ? ' ' : '') + v.toFixed(3)), pc = v => (v == null ? '—' : (v * 100).toFixed(1).padStart(5) + '%');
/* intervalo del IC por remuestreo de empresas */
function boot(rs, N) { let s = 11; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }, g = {}; rs.forEach(x => { if (isN(x.p) && isN(x.r)) (g[x.tk] = g[x.tk] || []).push(x); }); const t = Object.keys(g), o = []; for (let i = 0; i < N; i++) { const a = []; t.forEach(() => g[t[Math.floor(rnd() * t.length)]].forEach(q => a.push(q))); o.push(B.medir(a).ic); } return [cuantil(o, 0.05), cuantil(o, 0.95)]; }
console.log('Cortes (terciles de validación): ROIC', CORTE[0].map(pc), 'margen EBIT', CORTE[1].map(pc), 'acciones/año', CORTE[2].map(v => pc(-v)));
const rango = (x, y) => { const g = {}; x.forEach((q, i) => { if (isN(q.p) && isN(y[i].p) && isN(q.r)) (g[q.T] = g[q.T] || []).push(i); }); const o = x.map(q => Object.assign({}, q, { p: null })); Object.values(g).forEach(ix => { const a = B.rangos(ix.map(i => x[i].p)), b = B.rangos(ix.map(i => y[i].p)); ix.forEach((i, k) => { o[i].p = a[k] + b[k]; }); }); return o; };
[['diseño', () => X(M.diseno, D1)], ['validación (de aquí salió la regla)', () => val], ['CONFIRMACIÓN', () => X(M.confirmacion, carga('_conf'))]].forEach(([n, fx]) => {
  let x; try { x = fx(); } catch (e) { console.log('\n' + n + ': ' + e.message.slice(0, 80)); return; }
  console.log('\n' + n + ' · ' + new Set(x.map(q => q.r.tk)).size + ' empresas');
  const pt = x.map(puntos), pr = x.map(q => prever(q));
  [1, 3, 5].forEach(h => { const fl = v => x.map((q, i) => ({ tk: q.r.tk, T: q.r.T, p: v[i], r: q.r.r[h] })), c = fl(pt), b = fl(pr), m = B.medir(c), mb = B.medir(b), mm = B.medir(rango(b, c)), [lo, hi] = boot(c, 200);
    const ex = {}; B.porFecha(c).forEach(([, a]) => { const r0 = media(a.map(q => q.r)); a.forEach(q => { const k = q.p >= 5 ? 'alta' : q.p >= 2 ? 'media' : 'baja'; (ex[k] = ex[k] || []).push(q.r - r0); }); });
    console.log(' ' + h + ' años · IC calidad ' + f3(m.ic) + ' [' + f3(lo) + ',' + f3(hi) + '] fechas+ ' + m.icPos + '/' + m.fechas + ' · IC motor ' + f3(mb.ic) + ' · IC motor+calidad ' + f3(mm.ic) + ' · exceso/año: ' + ['alta', 'media', 'baja'].map(k => k + ' ' + pc(media(ex[k] || [])) + ' (n ' + (ex[k] || []).length + ')').join(', ')); });
});
