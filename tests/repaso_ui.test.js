/* El repaso se lanza solo cuando cambia algún dato, no molesta mientras escribes, no repite trabajo y aplica las correcciones que llegan por Drive. Cifras inventadas. */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', webmanifest: 'application/json' };
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0);
const espera = async (fn, m) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('no llegó: ' + m); };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ serviceWorkers: 'block' }), pg = await ctx.newPage(), errs = []; let sec = 0; pg.on('pageerror', e => errs.push(e.message));
  await ctx.route('https://**', r => r.abort());
  await ctx.route('**/datos/resumen.json*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ generado: 'g1', empresas: { ZZZ: {} } }) }));
  await ctx.route('**/datos/ZZZ.json*', r => { sec++; r.fulfill({ contentType: 'application/json', body: JSON.stringify({ divisa: 'USD', anios: [2023, 2024, 2025], hist: { ventas: [100, 110, 120], fco: [7, 8, 9] } }) }); });
  await pg.goto('http://localhost:' + srv.address().port + '/');
  const f = k => pg.evaluate(k => Store.get().fichas.ZZZ.hist[k], k);
  await pg.evaluate(() => { UI.repasoTiempos.espera = 100; UI.dlg('<p>escribiendo</p>'); Store.get().fichas.ZZZ = { ticker: 'ZZZ', nombre: 'Zeta', divisa: 'USD', anio_base: 2025, anios: [2023, 2024, 2025], conf: {}, notas: [], hist: { ventas: [100, 110, 120], ebit: [10, 11, 12], caja: [1, 1, 1] } }; Store.save(); });
  await pg.waitForTimeout(500); assert(!(await f('fco')), 'con un diálogo abierto no toca nada'); await pg.evaluate(() => UI.cerrar());
  await espera(() => f('fco'), 'hueco rellenado'); assert.deepEqual(await f('fco'), [7, 8, 9]);
  const u = await pg.evaluate(() => Store.get().updatedAt); await pg.waitForTimeout(500); assert.equal(await pg.evaluate(() => Store.get().updatedAt), u); assert.equal(sec, 1, 'no se vuelve a pedir lo mismo');
  // llega una corrección en el índice del PC: se aplica sola, sin versión nueva y sin contar como edición tuya
  await pg.evaluate(() => { Store.get().informes = { generado: 'n1', empresas: [], correcciones: [{ id: 'z1', tk: 'ZZZ', fecha: '2026-12-29', pisa: { caja: { 2025: 5 } }, nota: 'Caja del informe.' }] }; Store.save(true); });
  await espera(async () => (await f('caja'))[2] === 5, 'corrección'); assert.equal(await pg.evaluate(() => Store.get().updatedAt), u);
  await pg.reload(); await pg.waitForTimeout(1800); assert.deepEqual(await f('caja'), [1, 1, 5], 'queda guardado');
  assert.deepEqual(errs, []); console.log('repaso_ui ok'); await b.close(); srv.close();
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
