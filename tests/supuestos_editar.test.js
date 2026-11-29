/* Editar supuestos y múltiplos sin perder nada: una celda cambiada queda fija SOLO ella (el resto sigue siendo automático), vaciarla la devuelve
   al automático, cada cambio se puede deshacer y se guarda; los múltiplos históricos se corrigen desde «Múltiplos históricos», se aplican a los
   escenarios aunque hubiera un PER a mano, y se puede volver a los calculados. Sin datos personales. Uso: node tests/supuestos_editar.test.js */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const L = require('../js/logic.js'), root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/json' };
const d = L.normalizar(null); d.fichas.TST = Object.assign(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture_TST.json'), 'utf8')), { nombre: 'Test SA', divisa: 'USD', precio: 25, fecha_precio: L.today(),
  mult_hist: { per: 20, pfcf: 18, ev_ebitda: 12, ev_ebit: 14 }, mult_hist_auto: { fecha: '2026-11-01', anios: [2020, 2025], n: { per: 6, pfcf: 6 }, fuente: 'cierres' } });
const DATOS = JSON.stringify(d);
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0, async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 } }), pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await ctx.route(/api\.github\.com|accounts\.google\.com|precios\.json/, r => r.abort());
  await ctx.addInitScript(x => { if (!sessionStorage.getItem('t')) { localStorage.setItem('mi-cartera:datos:v1', x); sessionStorage.setItem('t', '1'); } }, DATOS);
  const celda = (s, k) => '#vista input[data-sc="' + s + '"][data-k="' + k + '"]', esc = () => pg.evaluate(() => Store.get().fichas.TST.escenarios || null);
  const poner = async (s, k, v) => { await pg.fill(celda(s, k), v); await pg.dispatchEvent(celda(s, k), 'change'); await pg.waitForTimeout(250); };
  try {
    await pg.goto('http://localhost:' + srv.address().port + '/'); await pg.waitForTimeout(600); await pg.evaluate(() => UI.abrirFicha('TST')); await pg.waitForTimeout(400);
    await pg.evaluate(() => document.querySelectorAll('#vista details').forEach(x => { x.open = true; }));
    assert.equal(await pg.inputValue(celda('conservador', 'per')), '20', 'PER automático = el histórico');
    /* 1 · un PER «por error»: solo esa celda queda fija */
    await poner('conservador', 'per', '35');
    assert.deepEqual(await esc(), { conservador: { per: 35 } }, 'solo la celda editada');
    assert(await pg.$eval(celda('conservador', 'per'), e => e.classList.contains('man')), 'resaltada'); assert(/1 celda puesta a mano/.test(await pg.textContent('#vista')));
    /* 2 · corregirlo y que quede guardado (también tras recargar) */
    await poner('conservador', 'per', '22'); await pg.reload(); await pg.waitForTimeout(600); await pg.evaluate(() => UI.abrirFicha('TST')); await pg.waitForTimeout(300); await pg.evaluate(() => document.querySelectorAll('#vista details').forEach(x => { x.open = true; }));
    assert.equal(await pg.inputValue(celda('conservador', 'per')), '22', 'guardado'); assert.deepEqual(await esc(), { conservador: { per: 22 } });
    /* 3 · vaciar = volver al automático; Deshacer lo recupera */
    await poner('conservador', 'per', ''); assert.equal(await esc(), null, 'todo automático'); assert.equal(await pg.inputValue(celda('conservador', 'per')), '20');
    assert(/vuelve al automático/.test(await pg.textContent('#toast')));
    await pg.click('#toast .toast-b'); await pg.waitForTimeout(250); assert.deepEqual(await esc(), { conservador: { per: 22 } }, 'Deshacer');
    /* 4 · escribir el mismo valor que el automático tampoco lo deja fijo */
    await poner('optimista', 'g', String(await pg.inputValue(celda('optimista', 'g')))); assert.deepEqual(await esc(), { conservador: { per: 22 } });
    /* 5 · los múltiplos históricos se corrigen desde su ventana y se aplican aunque hubiera un PER a mano */
    await pg.click('[data-v="multguia"]'); await pg.waitForTimeout(250); await pg.fill('#mg-per', '17'); await pg.click('#mg-ok'); await pg.waitForTimeout(300);
    let f = await pg.evaluate(() => Store.get().fichas.TST); assert.equal(f.mult_hist.per, 17); assert(!f.escenarios, 'el PER a mano deja paso al nuevo'); assert(/aplicados a los escenarios/.test(await pg.textContent('#toast')));
    await pg.evaluate(() => document.querySelectorAll('#vista details').forEach(x => { x.open = true; })); assert.equal(await pg.inputValue(celda('conservador', 'per')), '17');
    /* 6 · y volver a los calculados */
    await pg.click('[data-v="multguia"]'); await pg.waitForTimeout(250); await pg.click('#mg-auto'); await pg.waitForTimeout(300);
    f = await pg.evaluate(() => Store.get().fichas.TST); assert.equal(f.mult_hist.per, 20); assert(!f.mult_hist_manual && f.mult_hist_auto);
    /* 7 · «Restablecer supuestos» también se puede deshacer */
    await pg.evaluate(() => document.querySelectorAll('#vista details').forEach(x => { x.open = true; })); await poner('pesimista', 'm', '9');
    await pg.click('[data-v="reset"]'); await pg.waitForTimeout(250); assert.equal(await esc(), null); await pg.click('#toast .toast-b'); await pg.waitForTimeout(250); assert.deepEqual(await esc(), { pesimista: { m: 0.09 } });
    assert.deepEqual(errs, []); console.log('supuestos editar ok');
  } catch (e) { console.error('FALLO', e.message); process.exitCode = 1; }
  await b.close(); srv.close();
});
