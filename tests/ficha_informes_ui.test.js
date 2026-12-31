const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', webmanifest: 'application/json' };
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0);
(async () => {
  const b = await chromium.launch(), pg = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage(), errs = [];
  pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
  await pg.goto('http://localhost:' + srv.address().port + '/');
  await pg.evaluate(() => { Store.get().informes = { generado: '2026-10-30T10:00:00', avisos: [], empresas: [{ nombre: 'Aena', carpeta: 'Aena annual report', tk: 'AENA', ident: null, ultimo_anio: 2025, documentos: [{ anio: 2025, archivo: 'Aena_2025.pdf', tipo: 'AR', kb: 900 }], csv: 'Aena_datos.csv',
    datos: { divisa: 'EUR', anios: [2020, 2021, 2022, 2023, 2024, 2025], metricas: { 'Ventas': [1700, 2500, 4200, 4800, 5100, 5400], 'Beneficio operativo (EBIT)': [-400, 500, 1500, 2000, 2200, 2400], 'Beneficio neto': [-300, 300, 1100, 1500, 1700, 2100], 'BPA diluido': [-0.02, 0.02, 0.07, 0.10, 0.11, 0.14], 'Deuda neta / EBITDA': [9, 5, 3, 2.5, 2, 1.7] } } }] }; });
  await pg.evaluate(() => document.querySelector('[data-tab=informes]').click()); await pg.waitForTimeout(200);
  await pg.click('[data-inf="0"]'); await pg.waitForSelector('#inf-ficha'); await pg.click('#inf-ficha'); await pg.waitForTimeout(300);
  const r = await pg.evaluate(() => { const d = Store.get(); return { f: !!d.fichas.AENA, c: d.cribado.AENA && d.cribado.AENA.deuda_neta_ebitda, m: d.cribado.AENA && d.cribado.AENA.margen_ebit }; });
  assert(r.f && r.c === 1.7 && r.m === 44.4, JSON.stringify(r));
  // sin BPA: el motivo se explica dentro del diálogo
  await pg.evaluate(() => { const e = Store.get().informes.empresas[0]; delete e.datos.metricas['BPA diluido']; Store.save(); });
  await pg.evaluate(() => document.querySelector('[data-tab=informes]').click()); await pg.click('[data-inf="0"]'); await pg.click('#inf-ficha'); await pg.waitForTimeout(200);
  assert((await pg.textContent('#aviso-dlg')).includes('BPA diluido'));
  // completar con IA: el CSV no trae BPA; se pega una respuesta con ruido alrededor
  await pg.evaluate(() => { const d = Store.get(); delete d.fichas.AENA; delete d.cribado.AENA; });
  await pg.evaluate(() => UI.cerrar()); await pg.evaluate(() => document.querySelector('[data-tab=informes]').click()); await pg.click('[data-inf="0"]'); await pg.click('#inf-ia'); await pg.waitForSelector('#ia-r');
  assert((await pg.inputValue('#ia-p')).includes('BPA diluido') && /Yahoo/.test(await pg.inputValue('#ia-p')));
  await pg.fill('#ia-r', 'Claro:\n```json\n{"BPA diluido":[-0.02,0.02,0.07,0.10,0.11,0.14]}\n```\nFuente: informes.'); await pg.click('#ia-ok'); await pg.waitForTimeout(300);
  const r2 = await pg.evaluate(() => { const d = Store.get(); return { f: !!d.fichas.AENA, n: (d.fichas.AENA || {}).notas, m: d.cribado.AENA && d.cribado.AENA.margen_ebit }; });
  assert(r2.f && r2.m === 44.4 && r2.n.some(x => /IA/.test(x)) && r2.n.some(x => /Fuente: informes/.test(x)), JSON.stringify(r2));
  assert.deepEqual(errs, []); console.log('ficha_informes_ui ok'); await b.close(); srv.close();
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
