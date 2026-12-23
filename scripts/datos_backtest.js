/* Datos para el backtest (no los usa la app): cuentas tal como se publicaron (SEC) y cierres mensuales de dos muestras de empresas de EE. UU.
   · diseño: las que ya se usaban para ajustar el motor (elegidas hoy: sesgo de superviviente);
   · validación: no financieras del S&P 500 a principios de 2018, elegidas por estar en el índice entonces, sin mirar cómo les fue después.
   Salida: tests/datos_backtest/{cuentas,precios}.json.gz. Uso (GitHub Actions): node scripts/datos_backtest.js cuentas|precios [confirmacion] */
const fs = require('fs'), path = require('path'), zlib = require('zlib'), SEC = require('./datos_sec.js'), HP = require('./historico_precios.js');
const RAIZ = path.join(__dirname, '..'), DIR = path.join(RAIZ, 'tests', 'datos_backtest'), M = JSON.parse(fs.readFileSync(path.join(DIR, 'muestras.json'), 'utf8'));
const CONF = process.argv[3] === 'confirmacion', SUF = CONF ? '_conf' : '', TODAS = CONF ? M.confirmacion : [...new Set(M.diseno.concat(M.validacion))], esperar = ms => new Promise(r => setTimeout(r, ms));
const UA = { 'User-Agent': 'MiCartera-personal ' + (process.env.SEC_CONTACT || 'actions@users.noreply.github.com'), Accept: 'application/json' };
async function pedir(url) { let ult; for (let i = 0; i < 4; i++) { try { const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) }); if (r.ok) return r; ult = new Error('HTTP ' + r.status); if (r.status === 404) break; } catch (e) { ult = e; } await esperar(1500 * (i + 1)); } throw ult; }
/* Líneas que no lleva la app y piden los libros (Graham: NCAV; Novy-Marx: rentabilidad bruta; Sloan: devengos) */
const MAS = {
  activos: { tipo: 'saldo', tags: ['Assets'] }, activo_c: { tipo: 'saldo', tags: ['AssetsCurrent'] }, pasivo_c: { tipo: 'saldo', tags: ['LiabilitiesCurrent'] }, pasivo: { tipo: 'saldo', tags: ['Liabilities'] },
  bruto: { tipo: 'flujo', tags: ['GrossProfit'] }, coste: { tipo: 'flujo', tags: ['CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold'] }, idt: { tipo: 'flujo', tags: ['ResearchAndDevelopmentExpense'] },
  depre: { tipo: 'flujo', tags: ['Depreciation', 'DepreciationNonproduction'] }, amort: { tipo: 'flujo', tags: ['AmortizationOfIntangibleAssets', 'AdjustmentForAmortization'] },
  acc2: { tipo: 'flujo', tags: ['WeightedAverageNumberOfShareOutstandingBasicAndDiluted', 'WeightedAverageNumberOfSharesOutstandingBasic'], escala: 1e6, unidad: 'shares' },
  antes_imp: { tipo: 'flujo', tags: ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'] }
};
const guardar = (n, o) => { fs.writeFileSync(path.join(DIR, n + SUF + '.json.gz'), zlib.gzipSync(JSON.stringify(o), { level: 9 })); console.log(n + ': ' + Object.keys(o.empresas).length + ' empresas · fallos: ' + (Object.keys(o.fallos).map(k => k + ' (' + o.fallos[k] + ')').join(', ') || 'ninguno')); };
async function cuentas() {
  const mapa = Object.values(await (await pedir('https://www.sec.gov/files/company_tickers.json')).json()), out = { generado: new Date().toISOString(), empresas: {}, fallos: {} };
  for (const tk of TODAS) {
    try {
      const cik0 = (M.cik || {})[tk], e = cik0 ? { cik_str: cik0 } : mapa.find(x => x.ticker.toUpperCase() === tk.replace('.', '-')); if (!e) throw new Error('no está en la lista de la SEC');
      const cf = await (await pedir('https://data.sec.gov/api/xbrl/companyfacts/CIK' + String(e.cik_str).padStart(10, '0') + '.json')).json();
      const L = SEC.publicado(cf), L2 = SEC.publicado(cf, MAS); out.empresas[tk] = { nombre: cf.entityName, cik: +e.cik_str, lineas: Object.assign(L, L2) };
      Object.values(out.empresas[tk].lineas).forEach(a => a.forEach(h => { h[2] = +Number(h[2]).toPrecision(8); }));
    } catch (x) { out.fallos[tk] = x.message.slice(0, 80); }
    await esperar(200);
  }
  guardar('cuentas', out);
}
async function precios() {
  const out = { generado: new Date().toISOString(), empresas: {}, fallos: {} };
  for (const tk of TODAS) {
    try { const h = await HP.pedirHist(tk, 'USD'); out.empresas[tk] = { cierres: h.cierres, splits: h.splits || [], fuente: h.fuente, rango: h.rango }; } catch (x) { out.fallos[tk] = x.message.slice(0, 80); }
    await esperar(500);
  }
  guardar('precios', out);
}
({ cuentas, precios })[process.argv[2]]().catch(e => { console.error(e); process.exit(1); });
