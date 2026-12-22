/* Informe de valoración (Ajustes → «Informe de valoración»): un .md con la base del método, lo valorado para cartera y watchlist y lo que falta
   para que valoración y cribado sean fiables. Sin datos personales. Uso: node tests/informe.test.js */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const L = require('../js/logic.js'), root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', svg: 'image/svg+xml', webmanifest: 'application/json', md: 'text/markdown' };
const CR = JSON.parse(fs.readFileSync(path.join(root, 'cribado_inicial.json'), 'utf8')), tst = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixture_TST.json'), 'utf8'));
const d = L.normalizar(null); d.cribado = CR.cribado || CR;
const ficha = (n, estado, extra) => Object.assign(JSON.parse(JSON.stringify(tst)), { nombre: n, estado, divisa: 'USD', precio: 25, fecha_precio: L.today() }, extra || {});
d.fichas = { MSFT: ficha('Microsoft', 'cartera', { per_usuario: { per: 20 } }), AZO: ficha('AutoZone', 'watchlist', { mult_hist: { per: 18, pfcf: 20, ev_ebitda: 13, ev_ebit: 15 } }), CAN: ficha('Candidata SA', 'candidata') };
d.fichas.AZO.conf = { ventas: 'A', ebit: 'P' };
L.compra(d, { empresa: 'Microsoft', ticker: 'MSFT', broker: 'X', cantidad: 1, precio: 20, moneda: 'USD' });
L.compra(d, { empresa: 'Sin Ficha SL', ticker: 'ZZZ', broker: 'X', cantidad: 1, precio: 5, moneda: 'USD' });
const DATOS = JSON.stringify(d);
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0, async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true }), pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message));
  await ctx.route(/api\.github\.com|accounts\.google\.com|precios\.json/, r => r.abort());
  await ctx.addInitScript(x => { if (!sessionStorage.getItem('t')) { localStorage.setItem('mi-cartera:datos:v1', x); sessionStorage.setItem('t', '1'); } }, DATOS);
  try {
    await pg.goto('http://localhost:' + srv.address().port + '/'); await pg.waitForTimeout(700);
    await pg.click('#btn-ajustes'); await pg.waitForTimeout(200);
    const [dl] = await Promise.all([pg.waitForEvent('download'), pg.click('#a-inf-val')]);
    assert(/^informe-valoracion-\d{4}-\d\d-\d\d\.md$/.test(dl.suggestedFilename()), dl.suggestedFilename());
    const t = fs.readFileSync(await dl.path(), 'utf8'); if (process.env.INFORME_SALIDA) fs.writeFileSync(process.env.INFORME_SALIDA, t);
    /* 1 · base */
    assert(/# Parte 1 · Base de las valoraciones/.test(t) && /Precio objetivo a 5 años y rentabilidad/.test(t) && /Comparación con la base de conocimiento/.test(t), 'base del método');
    /* 2 · cartera y watchlist */
    assert(/## En cartera \(1\)[\s\S]*### MSFT — Microsoft · en cartera/.test(t)); assert(/Con tu PER 20/.test(t), 'tu PER');
    assert(/## Watchlist \(1\)[\s\S]*### AZO — AutoZone · watchlist/.test(t)); assert(!/### CAN — /.test(t.split('# Parte 3')[0]), 'las candidatas no van en la parte 2');
    assert(/\| Supuesto \| Conservador \| Pesimista \| Optimista \|/.test(t) && /\*\*Veredicto\*\*/.test(t) && /\*\*Cribado\*\*: /.test(t));
    assert(/Posiciones sin ficha de valoración: Sin Ficha SL \(ZZZ\)/.test(t));
    /* 3 · faltantes */
    const p3 = t.split('# Parte 3')[1]; assert(p3, 'parte 3');
    assert(/### MSFT[\s\S]*sin múltiplos históricos/.test(p3), 'MSFT con múltiplos genéricos');
    assert(/### AZO[\s\S]*líneas estimadas/.test(p3) && /fuente pública sin contrastar con el informe anual: EBIT/.test(p3));
    assert(/### ZZZ[\s\S]*no tiene ficha/.test(p3)); assert(/Cribado · sin dato en: /.test(p3) || /Cribado · sin cribado/.test(p3));
    assert.deepEqual(errs, []); console.log('informe ok (' + t.length + ' caracteres)');
  } catch (e) { console.error('FALLO', e.message); process.exitCode = 1; }
  await b.close(); srv.close();
});
