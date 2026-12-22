/* Lo que se cambia a mano no se pierde: «Editar datos» se guarda solo al cerrar la ventana sin pulsar «Guardar» (con Deshacer); «Cancelar» descarta;
   al salir de la app (pestaña oculta) con un campo a medio escribir (supuestos, «Tu PER»), se guarda; todo sigue tras recargar. Sin datos personales.
   Uso: node tests/guardar_al_salir.test.js */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const L = require('../js/logic.js'), root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/json' };
const d = L.normalizar(null); d.fichas.TST = Object.assign(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture_TST.json'), 'utf8')), { nombre: 'Test SA', divisa: 'USD', precio: 25, fecha_precio: L.today(), mult_hist: { per: 10, pfcf: 12, ev_ebitda: 7, ev_ebit: 8 } });
const DATOS = JSON.stringify(d), n = d.fichas.TST.anios.length - 1, v0 = d.fichas.TST.hist.ventas[n];
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0, async () => {
  const b = await chromium.launch(), pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.route(/api\.github\.com|accounts\.google\.com|precios\.json/, r => r.abort());
  await pg.addInitScript(x => { if (!sessionStorage.getItem('t')) { localStorage.setItem('mi-cartera:datos:v1', x); sessionStorage.setItem('t', '1'); } }, DATOS);
  const abrir = async () => { await pg.evaluate(() => UI.abrirFicha('TST')); await pg.waitForTimeout(400); await pg.evaluate(() => document.querySelectorAll('#vista details').forEach(x => { x.open = true; })); };
  const ventas = () => pg.evaluate(k => Store.get().fichas.TST.hist.ventas[k], n);
  const celdaV = '#dlg .hc[data-k="ventas"][data-j="' + n + '"]';
  const ocultar = () => pg.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  try {
    await pg.goto('http://localhost:' + srv.address().port + '/'); await pg.waitForTimeout(600); await abrir();
    /* 1 · Editar datos y cerrar con Escape (como la ✕ o «atrás»): se guarda solo, con Deshacer */
    await pg.click('[data-v="datos"]'); await pg.waitForTimeout(200); await pg.fill(celdaV, String(v0 + 111)); await pg.keyboard.press('Escape'); await pg.waitForTimeout(400);
    assert.equal(await ventas(), v0 + 111, 'guardado al cerrar'); assert(/Cambios guardados al cerrar/.test(await pg.textContent('#toast')));
    await pg.click('#toast .toast-b'); await pg.waitForTimeout(300); assert.equal(await ventas(), v0, 'Deshacer');
    /* 2 · «Cancelar» sí descarta */
    await pg.click('[data-v="datos"]'); await pg.waitForTimeout(200); await pg.fill(celdaV, String(v0 + 222)); await pg.click('#dlg .acts [data-a="cerrar"]'); await pg.waitForTimeout(300);
    assert.equal(await ventas(), v0, 'Cancelar descarta');
    /* 3 · «Guardar» sigue funcionando */
    await pg.click('[data-v="datos"]'); await pg.waitForTimeout(200); await pg.fill(celdaV, String(v0 + 333)); await pg.click('#v-ds'); await pg.waitForTimeout(300); assert.equal(await ventas(), v0 + 333);
    /* 4 · salir de la app con un supuesto y «Tu PER» a medio escribir (sin soltar el campo) */
    await abrir(); await pg.fill('#vista input[data-sc="conservador"][data-k="per"]', '13'); await ocultar(); await pg.waitForTimeout(300);
    assert.equal(await pg.evaluate(() => Store.get().fichas.TST.escenarios.conservador.per), 13, 'supuesto guardado al salir');
    await abrir(); await pg.fill('[data-v-peru]', '16'); await ocultar(); await pg.waitForTimeout(300);
    assert.equal(await pg.evaluate(() => Store.get().fichas.TST.per_usuario.per), 16, 'tu PER guardado al salir');
    /* 5 · y sigue ahí al volver a abrir */
    await pg.reload(); await pg.waitForTimeout(700); await abrir();
    assert.equal(await pg.inputValue('#vista input[data-sc="conservador"][data-k="per"]'), '13'); assert.equal(await pg.inputValue('[data-v-peru]'), '16'); assert.equal(await ventas(), v0 + 333);
    /* 6 · Precio de la ficha y Múltiplos históricos: se guardan al cerrar sin pulsar «Guardar» */
    await abrir(); await pg.click('[data-v="precio"]'); await pg.waitForTimeout(200); await pg.fill('#v-px', '31.5'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(400);
    assert.equal(await pg.evaluate(() => Store.get().precios['TST@ficha'].precio), 31.5, 'precio guardado al cerrar');
    await abrir(); await pg.click('[data-v="multguia"]'); await pg.waitForTimeout(200); await pg.fill('#mg-per', '18'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(400);
    assert.equal(await pg.evaluate(() => Store.get().fichas.TST.mult_hist.per), 18, 'múltiplos guardados al cerrar'); assert(/Cambios guardados al cerrar/.test(await pg.textContent('#toast')));
    /* múltiplo no válido: no se guarda y se avisa */
    await abrir(); await pg.click('[data-v="multguia"]'); await pg.waitForTimeout(200); await pg.fill('#mg-per', '99'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(400);
    assert.equal(await pg.evaluate(() => Store.get().fichas.TST.mult_hist.per), 18); assert(/No se guardaron los múltiplos/.test(await pg.textContent('#toast')));
    /* 7 · Compra: cerrar a medias no registra nada, pero se recupera al volver a abrir; «Cancelar» borra el borrador */
    await pg.evaluate(() => UI.irA('cartera')); await pg.waitForTimeout(300);
    const nPos = await pg.evaluate(() => Store.get().posiciones.length);
    await pg.evaluate(() => document.querySelector('[data-a="compra"]') ? document.querySelector('[data-a="compra"]').click() : null); await pg.waitForTimeout(300);
    if (!(await pg.$('#c-emp'))) throw new Error('no se abrió la ventana de compra');
    await pg.fill('#c-emp', 'Zeta Corp'); await pg.fill('#c-q', '7'); await pg.keyboard.press('Escape'); await pg.waitForTimeout(300);
    assert.equal(await pg.evaluate(() => Store.get().posiciones.length), nPos, 'no se registra sola'); assert(/borrador/.test(await pg.textContent('#toast')));
    await pg.evaluate(() => document.querySelector('[data-a="compra"]').click()); await pg.waitForTimeout(300);
    assert.equal(await pg.inputValue('#c-emp'), 'Zeta Corp'); assert.equal(await pg.inputValue('#c-q'), '7'); assert(/Recuperado/.test(await pg.textContent('#toast')));
    await pg.click('#dlg .acts [data-a="cerrar"]'); await pg.waitForTimeout(300);
    await pg.evaluate(() => document.querySelector('[data-a="compra"]').click()); await pg.waitForTimeout(300);
    assert.equal(await pg.inputValue('#c-emp'), '', 'Cancelar borra el borrador'); await pg.click('#dlg .acts [data-a="cerrar"]');
    assert.deepEqual(errs, []); console.log('guardar al salir ok');
  } catch (e) { console.error('FALLO', e.message); process.exitCode = 1; }
  await b.close(); srv.close();
});
