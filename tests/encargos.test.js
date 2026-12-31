/* «Pasar a valoración»: encargo en Drive (simulado), estados del PC, ficha creada sola, confirmación de empresa y errores. Cifras inventadas. */
const assert = require('assert'), { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), mime = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', svg: 'image/svg+xml', webmanifest: 'application/json' };
const srv = http.createServer((q, r) => { const p = path.join(root, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(p, (e, b) => { if (e) { r.writeHead(404); r.end(); } else { r.writeHead(200, { 'content-type': mime[p.split('.').pop()] || 'text/plain' }); r.end(b); } }); }).listen(0);
const STUB = `window.google={accounts:{oauth2:{initTokenClient:c=>({requestAccessToken:()=>setTimeout(()=>c.callback({access_token:'tok',expires_in:3600}),5)}),revoke:(t,f)=>f&&f()}}};`;
const F = {}, ENC = 'mi-cartera-encargos.json', EST = 'mi-cartera-encargos-estado.json', INF = 'mi-cartera-informes.json';   // Drive: nombre → texto
const espera = async (fn, m) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('no llegó: ' + m); };
(async () => {
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 800 } }), pg = await ctx.newPage(), errs = [];
  pg.setDefaultTimeout(6000); pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
  await ctx.route('https://api.github.com/**', r => r.fulfill({ status: 404, body: '' }));
  await ctx.route('https://accounts.google.com/gsi/client', r => r.fulfill({ contentType: 'text/javascript', body: STUB }));
  await ctx.route('https://www.googleapis.com/**', r => {
    const q = r.request(), u = new URL(q.url()), m = q.method(), json = o => r.fulfill({ contentType: 'application/json', body: JSON.stringify(o) }), id = decodeURIComponent(u.pathname.split('/').pop());
    if (m === 'GET' && id === 'files') { const n = /name='([^']+)'/.exec(u.searchParams.get('q'))[1]; return json({ files: F[n] ? [{ id: n, modifiedTime: new Date().toISOString() }] : [] }); }
    if (m === 'GET') return r.fulfill({ contentType: 'application/json', body: F[id] });
    if (m === 'PATCH') { F[id] = q.postData(); return json({ id }); }
    const p = q.postData().split('\r\n\r\n'), n = JSON.parse(p[1].split('\r\n--')[0]).name; F[n] = p[2].replace(/\r\n--[^\r\n]*--\s*$/, ''); json({ id: n });
  });
  await pg.goto('http://localhost:' + srv.address().port + '/');
  await pg.evaluate(() => { UI.encTiempos.rapido = 150; const d = Store.get(); ['FNX', 'KEYS', 'TFW'].forEach((k, i) => { d.cribado[k] = { ticker: k, nombre: ['Fonix', 'Keystone Law', 'FW Thorpe'][i], origen: 'manual', paso_manual: { fecha: '2026-12-29' } }; }); Store.save(); });
  const abre = async k => { await pg.evaluate(k => UI.abrirCribado(k), k); await pg.waitForTimeout(80); }, vista = () => pg.textContent('#vista');
  // sin Drive conectado: lo explica y no hace nada
  await abre('FNX'); await pg.click('[data-enc=pedir]'); assert(/Conecta primero Google Drive/.test(await pg.textContent('#dlg'))); await pg.click('#dlg [data-a=cerrar]');
  await pg.evaluate(() => Drive.conectar()); await espera(() => pg.evaluate(() => Drive.estado().estado === 'on'), 'conexión');
  const pide = async (k, s) => { const ya = F[ENC] ? JSON.parse(F[ENC]).encargos.map(x => x.id) : []; await abre(k); await pg.click('[data-enc=pedir]'); await pg.fill('#enc-s', s); await pg.click('#enc-ok'); await espera(() => F[ENC] && JSON.parse(F[ENC]).encargos.some(x => x.tk === k && !ya.includes(x.id) && x.simbolo === s.toUpperCase()), 'encargo ' + k); return JSON.parse(F[ENC]).encargos.find(x => x.tk === k); };
  const pc = (id, o) => { const e = F[EST] ? JSON.parse(F[EST]) : { encargos: {} }; e.latido = new Date().toISOString(); e.encargos[id] = Object.assign({ ts: e.latido }, o); F[EST] = JSON.stringify(e); };
  // encargo → en cola → descargando → lista → ficha creada, enlazada a su carpeta
  const x = await pide('FNX', 'fnx.l'); assert.equal(x.nombre, 'Fonix'); await espera(async () => /en cola/.test(await vista()), 'en cola');
  pc(x.id, { estado: 'descargando', empresa: 'Fonix Plc' }); await espera(async () => /descargando informes/.test(await vista()), 'descargando');
  const emp = (nombre, met) => ({ nombre, carpeta: nombre + ' annual report', ticker: null, ultimo_anio: 2026, documentos: [], csv: 'x.csv', datos: { divisa: 'GBP', anios: [2024, 2025, 2026], metricas: met } });
  const M = { 'Ventas': [60, 70, 80], 'Beneficio operativo (EBIT)': [10, 12, 14], 'Beneficio neto': [8, 9, 11], 'BPA diluido': [0.08, 0.09, 0.11] };
  F[INF] = JSON.stringify({ generado: '2026-12-29T15:00:00', avisos: [], empresas: [emp('Fonix FNX', M)] }); pc(x.id, { estado: 'lista', empresa: 'Fonix Plc', carpeta: 'Fonix FNX annual report', informes: 5 });
  await espera(() => pg.evaluate(() => !!Store.get().fichas.FNX), 'ficha');
  const f = await pg.evaluate(() => { const d = Store.get(); return { f: d.fichas.FNX, a: d.ajustes.alias_informes }; });
  assert.deepEqual(f.f.hist.ventas, [60, 70, 80]); assert.equal(f.f.estado, 'watchlist'); assert.equal(f.f.nombre, 'Fonix'); assert.equal(f.a.FNX, 'Fonix FNX annual report');
  await espera(() => JSON.parse(F[ENC]).encargos[0].hecho, 'marcado como hecho');
  // el PC duda de la empresa → se confirma y vuelve a la cola
  const y = await pide('KEYS', 'KEYS'); pc(y.id, { estado: 'confirmar', empresa: 'Keysight', msg: 'Con «KEYS» sale «Keysight», y tú pediste «Keystone Law»' });
  await espera(async () => /Keysight/.test(await vista()), 'confirmar'); await pg.click('[data-enc=confirmar]');
  await espera(() => { const z = JSON.parse(F[ENC]).encargos.find(q => q.tk === 'KEYS'); return z.id !== y.id && z.confirmado; }, 'confirmado');
  await espera(async () => /en cola/.test(await vista()), 'de nuevo en cola'); await pg.click('[data-enc=cancelar]'); await espera(() => !JSON.parse(F[ENC]).encargos.some(q => q.tk === 'KEYS'), 'cancelado');
  // error del PC: se ve el motivo como texto (sin interpretar HTML); y sin cifras suficientes no se inventa la ficha
  let z = await pide('TFW', 'TFW.L'); pc(z.id, { estado: 'error', msg: '<b>No encuentro</b> TFW' }); await espera(async () => /<b>No encuentro<\/b> TFW/.test(await vista()), 'error visible');
  z = await pide('TFW', 'TFW.L'); const o = JSON.parse(F[INF]); o.generado = '2026-12-29T16:00:00'; o.empresas.push(emp('Thorpe', { 'Ventas': [1, 2, 3] })); F[INF] = JSON.stringify(o); pc(z.id, { estado: 'lista', carpeta: 'Thorpe annual report' });
  await espera(async () => /faltan .*Beneficio neto/.test(await vista()), 'faltan cifras'); assert(!(await pg.evaluate(() => Store.get().fichas.TFW)));
  assert(await pg.locator('[data-enc=ia]').count(), 'queda la opción de la IA');
  // el PC completa después las cifras: la ficha se crea sola, con el asterisco explicado
  { const o2 = JSON.parse(F[INF]); o2.generado = '2026-12-29T17:00:00'; const t = o2.empresas.find(q => q.nombre === 'Thorpe'); t.datos.metricas = M; t.datos.notas = { 'Ventas': '2026: solo aparece en un informe' }; F[INF] = JSON.stringify(o2); pc(z.id, { estado: 'lista', carpeta: 'Thorpe annual report', ts: new Date(Date.now() + 2000).toISOString() });
    await pg.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await espera(() => pg.evaluate(() => !!Store.get().fichas.TFW), 'ficha tardía');
    const g = await pg.evaluate(() => Store.get().fichas.TFW); assert.equal(g.conf.ventas, 'E'); assert(g.notas.some(q => /asterisco: Ventas \(2026/.test(q)));
    await espera(() => !JSON.parse(F[ENC]).encargos.find(q => q.tk === 'TFW').falta, 'ya no falta'); }
  // Valoración: las pendientes llevan su botón o su estado
  await pg.evaluate(() => { UI.cribadoPasa = () => true; }); await pg.evaluate(() => document.querySelector('[data-tab=valoracion]').click()); await pg.$$eval('details', ds => ds.forEach(x => { x.open = true; })); await pg.waitForTimeout(150); assert(await pg.locator('[data-enc=pedir][data-k=KEYS]').count(), 'botón en pendientes'); 
  if (process.argv[2]) await pg.screenshot({ path: process.argv[2] });
  assert.deepEqual(errs, []); console.log('encargos ok'); await b.close(); srv.close();
})().catch(e => { console.error('FALLO', e.message); process.exit(1); });
