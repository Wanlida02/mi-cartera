/* v92: las empresas del cribado sin ficha reciben una sola, desde las cuentas del repositorio (datos/TK.json: SEC, 20-F IFRS o ESEF), en la watchlist;
   Collegium pasa a su ticker (COLL); las que aún no tienen cuentas quedan pendientes y se reintentan. Sin datos personales. Uso: node tests/fichas_cribado.test.js */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const L = require('../js/logic.js'), root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/json' };
const LISTA = ['ASX', 'ATYM', 'BZU', 'COLL', 'DEZ', 'OGI', 'REPX', 'SMWB'];
const ok = tk => { try { const j = JSON.parse(fs.readFileSync(path.join(root, 'datos', tk + '.json'), 'utf8')); return !j.error && Array.isArray(j.anios) && j.anios.length >= 3; } catch (e) { return false; } };
const d = L.normalizar(null); delete d.ajustes.parches;
['ASX', 'ATYM', 'BZU', 'COLLEGIUM PHARMACEUTICAL', 'DEZ', 'OGI', 'REPX', 'SMWB'].forEach(k => { d.cribado[k] = { ticker: k, nombre: k === 'COLLEGIUM PHARMACEUTICAL' ? 'Collegium Pharmaceutical' : k }; });
d.precios['COLLEGIUM PHARMACEUTICAL'] = { precio: 26.9, divisa: 'USD', fecha_precio: L.today() };
const n = L.normalizar(JSON.parse(JSON.stringify(d)));
assert(n.cribado.COLL && !n.cribado['COLLEGIUM PHARMACEUTICAL'] && n.precios.COLL, 'Collegium → COLL'); assert.deepEqual(n.ajustes.crear_fichas.sort(), LISTA, 'pendientes');
const DATOS = JSON.stringify(d);
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(root, u.replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0, async () => {
  const b = await chromium.launch(), pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.route(/api\.github\.com|accounts\.google\.com|precios\.json/, r => r.abort());
  await pg.addInitScript(x => { if (!sessionStorage.getItem('t')) { localStorage.setItem('mi-cartera:datos:v1', x); sessionStorage.setItem('t', '1'); } }, DATOS);
  try {
    await pg.goto('http://localhost:' + srv.address().port + '/'); await pg.waitForTimeout(3500);
    const r = await pg.evaluate(() => { const d = Store.get(); return { fichas: Object.keys(d.fichas).sort(), pend: d.ajustes.crear_fichas || [], est: Object.fromEntries(Object.entries(d.fichas).map(([k, f]) => [k, f.estado + '|' + f.divisa])) }; });
    const esperadas = LISTA.filter(ok), pendientes = LISTA.filter(tk => !ok(tk));
    assert.deepEqual(r.fichas, esperadas, 'creadas las que tienen cuentas: ' + JSON.stringify(r));
    assert.deepEqual(r.pend.sort(), pendientes, 'el resto, pendientes');
    assert(esperadas.includes('REPX') && r.est.REPX === 'watchlist|USD');
    if (esperadas.includes('ASX')) assert.equal(r.est.ASX, 'watchlist|TWD', 'ASX en su moneda');
    /* se valoran sin errores */
    const v = await pg.evaluate(t => t.map(tk => { const x = Logic.valoracion(Store.get(), tk); return tk + ':' + (x && (x.error || (x.ref == null ? 'sin ref' : 'ok'))); }), esperadas);
    assert(v.every(x => !/ficha incompleta|undefined/.test(x)), JSON.stringify(v));
    /* una sola vez: al recargar no se duplica nada */
    await pg.reload(); await pg.waitForTimeout(2500); assert.deepEqual(await pg.evaluate(() => Object.keys(Store.get().fichas).sort()), esperadas);
    assert.deepEqual(errs, []); console.log('fichas cribado ok (' + esperadas.join(', ') + (pendientes.length ? ' · pendientes ' + pendientes.join(', ') : '') + ') · ' + v.join(' '));
  } catch (e) { console.error('FALLO', e.message); process.exitCode = 1; }
  await b.close(); srv.close();
});
