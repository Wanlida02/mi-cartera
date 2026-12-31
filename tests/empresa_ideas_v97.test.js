/* Resumen con análisis general, pestaña Ideas (watchlist, agente, cribado) y página de cada empresa con «atrás» */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2' };
const IDEAS = { actualizado: '2026-12-31', ideas: [{ tk: 'ZZZ', nombre: 'Zeta Uno', que: 'Prueba', divisa: 'USD', precio: 10, fecha: '2026-12-31', entrada: 12, maximo: 15, por: 'Motivo de prueba', riesgo: '<b>Riesgo</b> de prueba' }] };
const srv = http.createServer((q, r) => { const u = q.url.split('?')[0]; const p = path.join(root, u.replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0);
(async () => {
  const b = await chromium.launch(), pg = await (await b.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' })).newPage(), errs = [];
  pg.on('pageerror', e => errs.push(e.message)); await pg.route(u => u.hostname !== 'localhost', r => r.abort());
  await pg.goto('http://localhost:' + srv.address().port + '/');
  await pg.evaluate(() => { const d = Store.get(), A = [2020, 2021, 2022, 2023, 2024, 2025], n = v => A.map(() => v);
    for (const [k, e] of [['UNO', 'cartera'], ['DOS', 'watchlist']]) d.fichas[k] = { ticker: k, nombre: 'Empresa ' + k, divisa: 'USD', estado: e, sector: 'Industria', precio: 50, fecha_precio: Logic.today(), anio_base: 2025, anios: A, conf: {}, fuentes: [], notas: [], hist: { ventas: n(1000), ebit: n(200), ni_reportado: n(150), acciones: n(50), bpa: n(3) } };
    d.posiciones.push({ empresa: 'Empresa UNO', ticker: 'UNO', broker: 'XTB', sector: 'Industria', moneda: 'USD', acciones: 10, precio_medio: 40, precio_actual: 50, coste_eur: 350 }); Store.save(); UI.render(); });
  await pg.evaluate(o => localStorage.setItem('mi-cartera:ideas', JSON.stringify(o)), IDEAS);
  const vista = () => pg.textContent('#vista');
  assert(/Análisis general/.test(await vista()), 'análisis general en Resumen');
  await pg.click('[data-tab=ideas]'); await pg.waitForFunction(() => /Zeta Uno/.test(document.querySelector('#vista').textContent));
  const t = await vista(); assert(/Watchlist/.test(t) && /Empresa DOS/.test(t) && /Recomendadas por el agente/.test(t) && !/Empresa UNO/.test(t), t.slice(0, 400));
  assert.equal(await pg.locator('#vista b', { hasText: /^Riesgo$/ }).count() <= 1, true); assert(/<b>Riesgo<\/b> de prueba/.test(t), 'el texto de ideas.json se muestra escapado');
  /* Página de la empresa y las dos formas de volver */
  await pg.click('[data-tab=cartera]'); await pg.click('[data-pos="0"]'); assert.equal(await pg.textContent('#tit'), 'Empresa UNO');
  for (const [g, re] of [['val', /Escenarios|Ficha|ficha/], ['res', /resultados|fecha/i], ['pos', /Comprar más/]]) { await pg.click('.emp-nav [data-go=' + g + ']'); await pg.waitForTimeout(100); assert(re.test(await vista()), g); assert.equal(await pg.textContent('#tit'), 'Empresa UNO'); assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'sin scroll horizontal en ' + g); }
  await pg.click('#emp-atras'); await pg.waitForFunction(() => document.querySelector('#tit').textContent === 'Cartera');
  await pg.click('[data-pos="0"]'); await pg.waitForTimeout(100); await pg.goBack(); await pg.waitForFunction(() => document.querySelector('#tit').textContent === 'Cartera');
  await pg.click('[data-tab=mas]'); assert(/Resultados/.test(await vista()) && /Informes/.test(await vista()));
  assert.deepEqual(errs, []); console.log('empresa_ideas_v97 ok'); await b.close(); srv.close();
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
