/* Móvil (v98): «+ Compra» desde la página de una empresa, cabecera fija bajo la barra de estado y deslizar para cambiar de apartado */
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2' };
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0);
(async () => {
  const b = await chromium.launch(), cx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), pg = await cx.newPage(), errs = [], cdp = await cx.newCDPSession(pg);
  pg.on('pageerror', e => errs.push(e.message)); await pg.route(u => u.hostname !== 'localhost', r => r.abort()); await pg.route('**/precios.json*', r => r.fulfill({ status: 404, body: '' }));
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } });
  await pg.goto('http://localhost:' + srv.address().port + '/');
  await pg.evaluate(() => { const d = Store.get(), A = [2020, 2021, 2022, 2023, 2024, 2025], n = v => A.map(() => v);
    d.fichas.DOS = { ticker: 'DOS', nombre: 'EMPRESA DOS HOLDINGS INC.', divisa: 'CAD', estado: 'watchlist', sector: 'Industria', precio: 50, fecha_precio: Logic.today(), anio_base: 2025, anios: A, conf: {}, fuentes: [], notas: [], hist: { ventas: n(1000), ebit: n(200), ni_reportado: n(150), acciones: n(50), bpa: n(3) } };
    d.precios.DOS = { precio: 36, divisa: 'USD', fecha_precio: Logic.today() }; d.resultados.push({ id: 'r', tk: 'DOS', periodo: 'T1 2027', fecha: '2030-01-01', estado: 'pendiente' });
    d.posiciones.push({ empresa: 'Uno', ticker: 'UNO', broker: 'XTB', sector: 'Salud', moneda: 'USD', cantidad: 10, precio_medio_compra: 40 }); Store.save(); UI.abrirFicha('DOS'); });
  await pg.waitForTimeout(200); assert.equal(await pg.textContent('#tit'), 'Empresa Dos Holdings');
  /* Cabecera: por debajo de la barra de estado, y sigue en su sitio al bajar */
  const caja = s => pg.evaluate(s => document.querySelector(s).getBoundingClientRect().toJSON(), s);
  await pg.evaluate(() => scrollTo(0, 400)); await pg.waitForTimeout(150); assert(await pg.evaluate(() => scrollY) > 100, 'la página se desplaza');
  const [tit, top, nav, fab, tabs] = await Promise.all(['#tit', '.top', '.emp-nav', '.fab', '#tabs'].map(caja));
  assert.equal(top.top, 0); assert(tit.top >= 59, 'título bajo la hora: ' + tit.top); assert(Math.abs(nav.top - top.bottom) < 1.5, 'apartados pegados a la cabecera: ' + nav.top + ' / ' + top.bottom); assert(fab.bottom <= tabs.top);
  assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'sin scroll horizontal');
  if (process.argv[2] && /png$/.test(process.argv[2])) await pg.screenshot({ path: process.argv[2] });
  /* Deslizar: apartado siguiente y anterior; un gesto vertical o corto no cambia nada */
  const gesto = async (x0, y0, x1, y1) => { const t = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); await t('touchStart', x0, y0); await t('touchMove', (x0 + x1) / 2, (y0 + y1) / 2); await t('touchMove', x1, y1); await t('touchEnd'); await pg.waitForTimeout(150); };
  const act = () => pg.textContent('.emp-nav [aria-current]');
  await gesto(300, 500, 100, 505); assert.equal(await act(), 'Resultados'); await gesto(100, 500, 300, 505); assert.equal(await act(), 'Valoración');
  await gesto(200, 600, 210, 350); assert.equal(await act(), 'Valoración'); await gesto(200, 500, 160, 500); assert.equal(await act(), 'Valoración');
  /* Compra: en la moneda en la que cotiza, no en la de las cuentas */
  await pg.click('.fab'); assert.equal(await pg.inputValue('#c-m'), 'USD'); assert.equal(await pg.inputValue('#c-tk'), 'DOS'); assert.equal(await pg.inputValue('#c-p'), '', 'el precio no se rellena solo');
  await pg.fill('#c-q', '100'); await pg.fill('#c-p', '35'); await pg.click('[data-bk=XTB]'); assert(/3500,00 \$/.test(await pg.textContent('#c-tot'))); await pg.click('#ok'); await pg.waitForTimeout(150);
  assert.deepEqual(await pg.evaluate(() => { const p = Store.get().posiciones[1]; return [p.ticker, p.broker, p.moneda, p.cantidad, p.precio_medio_compra, p.sector]; }), ['DOS', 'XTB', 'USD', 100, 35, 'Industria']);
  assert(/en cartera/.test(await pg.textContent('#sub'))); await pg.click('.fab'); await pg.fill('#c-q', '100'); await pg.fill('#c-p', '37'); assert(/200 acciones a 36,00 \$/.test(await pg.textContent('#c-tot')), await pg.textContent('#c-tot'));
  await pg.click('#ok'); await pg.waitForTimeout(150); assert.deepEqual(await pg.evaluate(() => { const d = Store.get(); return [d.posiciones.length, d.posiciones[1].cantidad, d.posiciones[1].precio_medio_compra]; }), [2, 200, 36]);
  await pg.click('[data-tab=ideas]'); assert(!/Empresa Dos|EMPRESA DOS/.test(await pg.textContent('#vista')), 'lo comprado sale de la watchlist');
  await gesto(300, 500, 100, 505); assert.equal(await pg.textContent('#tit'), 'Más');
  assert.deepEqual(errs, []); console.log('movil_v98 ok'); await b.close(); srv.close();
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
