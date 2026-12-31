/* «Tu PER»: un campo en la ficha; con valor, segunda valoración (mismo crecimiento y margen, múltiplos en proporción) junto a la del sistema,
   en la ficha y en la lista; se guarda, se quita vaciándolo y se puede deshacer. Sin datos personales. Uso: node tests/tu_per.test.js */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
global.window = global; global.Val = require('../js/val.js'); const L = require('../js/logic.js');
const root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/json' };
const d = L.normalizar(null); d.fichas.TST = Object.assign(JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture_TST.json'), 'utf8')), { nombre: 'Test SA', divisa: 'USD', precio: 25, fecha_precio: L.today(), estado: 'watchlist', mult_hist: { per: 10, pfcf: 12, ev_ebitda: 7, ev_ebit: 8 } });
/* lógica: PER 15 → todos los múltiplos ×1,5; más rentabilidad que con 10 */
{ const sc = Val.defaults(d.fichas.TST).conservador, s2 = L.escConPer(sc, 15); assert.equal(s2.per, 15); assert(Math.abs(s2.pfcf - 18) < 1e-9 && Math.abs(s2.ev_ebitda - 10.5) < 1e-9 && s2.g === sc.g && s2.m === sc.m); }
const DATOS = JSON.stringify(d);
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0, async () => {
  const b = await chromium.launch(), pg = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.route(/api\.github\.com|accounts\.google\.com|precios\.json/, r => r.abort());
  await pg.addInitScript(x => { if (!sessionStorage.getItem('t')) { localStorage.setItem('mi-cartera:datos:v1', x); sessionStorage.setItem('t', '1'); } }, DATOS);
  const abrir = async () => { await pg.evaluate(() => UI.abrirFicha('TST')); await pg.waitForTimeout(400); };
  const poner = async v => { await pg.fill('[data-v-peru]', v); await pg.dispatchEvent('[data-v-peru]', 'change'); await pg.waitForTimeout(300); };
  try {
    await pg.goto('http://localhost:' + srv.address().port + '/'); await pg.waitForTimeout(600); await abrir();
    assert(/El sistema sale a PER 10/.test(await pg.textContent('#vista')), 'sin valor: solo la pista');
    await poner('15');
    assert.deepEqual(await pg.evaluate(() => Store.get().fichas.TST.per_usuario.per), 15);
    const t = await pg.textContent('#vista'); assert(/Con tu PER 15/.test(t) && /\(sistema 10\)/.test(t), t.slice(0, 200));
    const r = await pg.evaluate(() => { const v = Logic.valoracion(Store.get(), 'TST'); return [v.ref, v.refUsuario]; }); assert(r[1] > r[0], 'con PER 15 rinde más: ' + r);
    await pg.evaluate(() => document.querySelector('[data-tab=valoracion]').click()); await pg.waitForTimeout(300); await pg.evaluate(() => document.querySelectorAll('#vista details').forEach(x => { x.open = true; }));
    assert(/tu PER 15/.test(await pg.textContent('#vista')), 'también en la lista');
    await pg.reload(); await pg.waitForTimeout(600); await abrir(); assert.equal(await pg.inputValue('[data-v-peru]'), '15', 'guardado');
    await poner(''); assert.equal(await pg.evaluate(() => Store.get().fichas.TST.per_usuario || null), null); assert(/quitado/.test(await pg.textContent('#toast')));
    await pg.click('#toast .toast-b'); await pg.waitForTimeout(300); assert.equal(await pg.evaluate(() => Store.get().fichas.TST.per_usuario.per), 15, 'Deshacer');
    assert.deepEqual(errs, []); console.log('tu per ok');
  } catch (e) { console.error('FALLO', e.message); process.exitCode = 1; }
  await b.close(); srv.close();
});
/* v89: «Tu PER» propuesto en las fichas que no tenían uno; el que ya hubieras puesto no se toca */
{
  const x = L.normalizar(null); delete x.ajustes.parches; x.fichas = { MU: { nombre: 'Micron', anios: [2025], hist: { ventas: [1] } }, RGLD: { nombre: 'Royal Gold', anios: [2025], hist: { ventas: [1] }, per_usuario: { per: 30 } } };
  const y = L.normalizar(x); assert.equal(y.fichas.MU.per_usuario.per, 10); assert.equal(y.fichas.RGLD.per_usuario.per, 30, 'el tuyo se respeta');
  console.log('tu per v89 ok');
}
