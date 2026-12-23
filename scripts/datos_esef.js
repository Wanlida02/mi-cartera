/* Cuentas anuales de empresas europeas desde sus informes oficiales en formato electrónico (ESEF, xBRL de la UE), vía filings.xbrl.org.
   Busca el LEI de la empresa en GLEIF por su nombre, baja los xBRL-JSON de sus últimos informes anuales y los convierte al formato de la SEC
   (companyfacts) para leerlos con el mismo lector IFRS de datos_sec.js. Escribe datos/TICKER.json como el de las empresas de EE. UU.
   Uso: node scripts/datos_esef.js TICKER "Nombre legal o parte" [LEI] */
const fs = require('fs'), path = require('path'), SEC = require('./datos_sec.js');
const RAIZ = path.join(__dirname, '..'), UA = { 'User-Agent': 'MiCartera-personal research', Accept: 'application/json' };
const esperar = ms => new Promise(r => setTimeout(r, ms));
async function pedir(url, tipo) {
  let ult; for (let i = 0; i < 4; i++) { try { const r = await fetch(url, { headers: Object.assign({}, UA, tipo ? { Accept: tipo } : {}), signal: AbortSignal.timeout(90000) }); if (r.ok) return r; ult = new Error('HTTP ' + r.status + ' en ' + url); if (r.status === 404) break; } catch (e) { ult = e; } await esperar(3000 * (i + 1)); }
  throw ult;
}
/* LEI por nombre (GLEIF): el primero activo cuyo nombre legal contenga el texto */
async function leiDe(nombre) {
  const j = await (await pedir('https://api.gleif.org/api/v1/lei-records?filter[fulltext]=' + encodeURIComponent(nombre) + '&page[size]=10', 'application/vnd.api+json')).json();
  const c = (j.data || []).map(x => ({ lei: x.id, nombre: x.attributes.entity.legalName.name, estado: x.attributes.entity.status, pais: x.attributes.entity.legalAddress.country }));
  console.log('GLEIF «' + nombre + '»:', c.map(x => x.lei + ' ' + x.nombre + ' (' + x.pais + ', ' + x.estado + ')').join(' | '));
  const q = nombre.toLowerCase(), act = c.filter(x => x.estado === 'ACTIVE');
  const e = act.find(x => x.nombre.toLowerCase() === q) || act.find(x => x.nombre.toLowerCase().startsWith(q + ' ') || x.nombre.toLowerCase().startsWith(q)) || act.find(x => x.nombre.toLowerCase().includes(q));   // primero el nombre exacto (DEUTZ AG, no SAME DEUTZ-FAHR)
  if (!e) throw new Error('Sin LEI para «' + nombre + '» (candidatos: ' + c.map(x => x.nombre).join(', ') + ')');
  return e;
}
/* xBRL-JSON (OIM) → hechos {concepto: {unidad: [{start,end,val,form,filed}]}} sin dimensiones extra (solo el consolidado) */
function hechosDe(oim, filed, out) {
  const F = oim.facts || {};
  Object.values(F).forEach(f => {
    const d = f.dimensions || {}, c = d.concept; if (!c || !/^ifrs-full:/.test(c)) return;
    if (Object.keys(d).some(k => !['concept', 'entity', 'period', 'unit', 'language'].includes(k))) return;   // con ejes (segmentos, componentes del patrimonio…): fuera
    const v = Number(f.value); if (!isFinite(v)) return;
    const u = String(d.unit || '').replace(/iso4217:/g, '').replace('xbrli:shares', 'shares'), per = String(d.period || '');
    let start = null, end; if (per.includes('/')) { const [a, b] = per.split('/'); start = a.slice(0, 10); end = new Date(Date.parse(b) - 864e5).toISOString().slice(0, 10); } else end = new Date(Date.parse(per) - (per.length > 10 ? 864e5 : 0)).toISOString().slice(0, 10);
    const tag = c.replace('ifrs-full:', ''), U = (out[tag] = out[tag] || { units: {} }).units, unidad = u.includes('/') ? u.replace(/shares$/, 'shares') : u;
    (U[unidad] = U[unidad] || []).push({ start, end, val: v, form: '20-F', filed });
  });
}
async function principal(tk, nombre, leiDado) {
  const e = leiDado ? { lei: leiDado, nombre } : await leiDe(nombre);
  const fj = await (await pedir('https://filings.xbrl.org/api/filings?filter[entity.identifier]=' + e.lei + '&sort=-period_end&page[size]=20', 'application/vnd.api+json')).json();
  const fil = (fj.data || []).map(x => x.attributes).filter(a => a.json_url);
  console.log(tk + ': ' + fil.length + ' informes ESEF (' + fil.map(a => a.period_end).join(', ') + ')');
  if (!fil.length) throw new Error('Sin informes ESEF para ' + e.lei);
  const porAnio = {}; fil.forEach(a => { const y = String(a.period_end).slice(0, 4); if (!porAnio[y] || (a.processed || '') > (porAnio[y].processed || '')) porAnio[y] = a; });   // uno por ejercicio (el último procesado)
  const facts = {};
  for (const a of Object.values(porAnio).sort((x, y) => (x.period_end < y.period_end ? 1 : -1)).slice(0, 6)) {
    const url = a.json_url.startsWith('http') ? a.json_url : 'https://filings.xbrl.org' + a.json_url;
    try { hechosDe(await (await pedir(url)).json(), String(a.processed || a.date_added || a.period_end).slice(0, 10), facts); console.log('  ' + a.period_end + ' ✓'); }
    catch (x) { console.log('  ' + a.period_end + ' ✗ ' + x.message); }
    await esperar(1500);
  }
  const r = SEC.construir({ entityName: e.nombre, facts: { 'ifrs-full': facts } });
  r.notas = r.notas.filter(x => !/SEC|20-F/.test(x)).concat(['Cuentas IFRS de los informes anuales oficiales en formato ESEF (filings.xbrl.org, LEI ' + e.lei + '), en ' + r.moneda + '. Sin informes trimestrales: no hay últimos 12 meses.']);
  const salida = { ticker: tk, nombre: e.nombre, lei: e.lei, divisa: r.moneda, generado: new Date().toISOString(), fuente: 'ESEF (filings.xbrl.org)', anios: r.anios, hist: r.hist, ttm: null, ultimo_ejercicio: r.ultimo, precio: null, notas: r.notas, faltan: r.faltan };
  fs.writeFileSync(path.join(RAIZ, 'datos', tk.replace(/[^A-Z0-9]/g, '_') + '.json'), JSON.stringify(salida, null, 1) + '\n');
  console.log(tk + ': ' + r.anios[0] + '–' + r.anios[r.anios.length - 1] + ' en ' + r.moneda + ' · sin datos: ' + (r.faltan.join(', ') || 'ninguna línea'));
  return salida;
}
/* --lista: todas las de datos/esef_lista.json (cada semana); un fallo (servidor caído) no para las demás ni borra lo que ya había */
async function lista() {
  const L = JSON.parse(fs.readFileSync(path.join(RAIZ, 'datos', 'esef_lista.json'), 'utf8')).empresas || {}; let ok = 0;
  for (const tk of Object.keys(L)) { try { await principal(tk, L[tk].nombre, L[tk].lei); ok++; } catch (e) { console.log(tk + ': ' + e.message); } await esperar(2000); }
  console.log('ESEF: ' + ok + '/' + Object.keys(L).length);
}
if (require.main === module && process.argv[2] === '--lista') lista().catch(e => { console.error('ERROR', e.message); process.exit(1); });
else if (require.main === module) principal(process.argv[2], process.argv[3], process.argv[4]).catch(e => { console.error('ERROR', e.message); process.exit(1); });
module.exports = { hechosDe, principal };
