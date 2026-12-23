/* Auditoría v93: piezas del motor elegidas con el backtest antiguo (que premiaba el optimismo), medidas otra vez con IC, pendiente y error centrado.
   Uso: node tests/backtest_auditoria.js diseno|validacion [--h=3] */
const { V, B, M, CORTES, ctx, prever, arg } = require('./backtest_v93.js');
const quien = process.argv[2] === 'validacion' ? 'validacion' : 'diseno', H = +arg('h', 3), U = B.universo(V, M[quien], CORTES, { cuentas: B.gz('cuentas'), precios: B.gz('precios') }).filas;
const E0 = Object.assign({}, V.EXP), C0 = Object.assign({}, V.CFG);
const corre = (exp, cfg, mod) => { Object.keys(V.EXP).forEach(k => delete V.EXP[k]); Object.assign(V.EXP, E0, exp || {}); Object.assign(V.CFG, C0, cfg || {}); return U.map(r => { const x = ctx(r); return { tk: r.tk, T: r.T, p: prever(x, mod), r: r.r[H] }; }); };
const f3 = v => (v >= 0 ? ' ' : '') + v.toFixed(3), base = corre(), mb = B.medir(base);
console.log(quien, 'h', H, 'BASE IC', f3(mb.ic), 'pend', f3(mb.pend), 'err', (mb.errC * 100).toFixed(1) + '%');
[['sin capex normalizado', { capex: null }], ['sin normalizar crisis', null, { crisis: false }], ['sin fade (crecimiento constante)', null, null, () => ({ fade: false })],
  ['v91: referencia mediana', { refMediana: true }], ['v91: sin P/FCF inflado', { pfcfAlto: 1.35 }], ['v91: D&A del exceso de capex', { daExceso: 7 }], ['balance dinámico', { dyn: true }], ['crecimiento por acción (gdil)', { gdil: true }], ['tope PER 28 si g5<10 %', { capPer: 28 }]
].forEach(([n, e, c, m]) => { const v = corre(e, c, m), a = B.medir(v), k = B.comparar(base, v, 200), dif = v.filter((x, i) => Math.abs((x.p || 0) - (base[i].p || 0)) > 1e-6).length; console.log(n.padEnd(36), 'cambian', String(dif).padStart(4), 'IC', f3(a.ic), 'ΔIC', f3(k.dIC), '[' + f3(k.bajo) + ',' + f3(k.alto) + ']', 'pend', f3(a.pend), 'err', (a.errC * 100).toFixed(1) + '%'); });
