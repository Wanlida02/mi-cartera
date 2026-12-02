/* La ficha muestra «Revisar» en vez de «Compra» cuando la compra depende de recuperar un múltiplo de prima, y el EPV como contraste. Sin datos personales.
   Uso: node tests/restricciones_ui.test.js */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
global.window = global; global.Val = require('../js/val.js'); const L = require('../js/logic.js'); global.Logic = L; global.Store = { get: () => null };
eval(fs.readFileSync(path.join(__dirname, '../js/datos-web.js'), 'utf8').replace('const DatosWeb', 'global.DatosWeb'));
const root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/json' };
const d = L.normalizar(null); d.ajustes.parches = (d.ajustes.parches || []).concat(['v83-adbe', 'v84-adbe']);   // sin los parches de ADBE: ficha «como la de la SEC»
d.fichas.ADBE = Object.assign(DatosWeb.aFicha(JSON.parse(fs.readFileSync(path.join(__dirname, '../datos/ADBE.json'), 'utf8')), '2026-11-29'), { mes_cierre: 11, precio: 234.79, fecha_precio: L.today(), mult_hist: { per: 46.5, pfcf: 33, ev_ebitda: 35.7, ev_ebit: 40.7 } });
const DATOS = JSON.stringify(d);
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0, async () => {
  const b = await chromium.launch(), pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.route(/api\.github\.com|accounts\.google\.com|precios\.json/, r => r.abort());
  await pg.addInitScript(x => { if (!sessionStorage.getItem('t')) { localStorage.setItem('mi-cartera:datos:v1', x); sessionStorage.setItem('t', '1'); } }, DATOS);
  try {
    await pg.goto('http://localhost:' + srv.address().port + '/'); await pg.waitForTimeout(600); await pg.evaluate(() => UI.abrirFicha('ADBE')); await pg.waitForTimeout(500);
    const t = await pg.textContent('#vista');
    assert(/Revisar: la compra depende de recuperar un múltiplo alto/.test(t), 'título'); assert(/justificado por su rentabilidad/.test(t));
    assert(/Sin crecimiento \(EPV\)/.test(t), 'EPV como contraste');
    /* con múltiplos normalizados, vuelve a ser «Compra» */
    await pg.evaluate(() => { Store.get().fichas.ADBE.mult_hist = { per: 20, pfcf: 18, ev_ebitda: 15, ev_ebit: 17 }; UI.render(); }); await pg.waitForTimeout(300);
    assert(/Compra: supera tu objetivo/.test(await pg.textContent('#vista')));
    assert.deepEqual(errs, []); console.log('restricciones ui ok');
  } catch (e) { console.error('FALLO', e.message); process.exitCode = 1; }
  await b.close(); srv.close();
});
