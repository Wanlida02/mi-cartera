/* Repaso de datos: cada vez que cambia un dato (llega el índice de informes del PC, una corrección, una ficha nueva o editada…) se repasa TODO lo que
   falta en todas las fichas y se rellena con lo que ya hay publicado. No hay tarea programada ni hace falta una versión nueva de la app para corregir una cifra:
   · correcciones: viajan dentro del índice de informes (tu Drive); en el PC están en _herramientas/correcciones.json
   · huecos: 1.º datos/TICKER.json (cuentas oficiales de la SEC); 2.º las cifras de tus informes (CSV del PC)
   Solo rellena casillas vacías: nunca cambia una cifra que ya esté. */
const Repaso = (function () {
  const L = typeof Logic !== 'undefined' ? Logic : require('./logic.js'), V = L.V || (typeof Val !== 'undefined' ? Val : require('./val.js'));
  const isN = v => typeof v === 'number' && isFinite(v), copia = o => JSON.parse(JSON.stringify(o)), rel = (a, b) => Math.abs(a - b) / Math.max(Math.abs(a), Math.abs(b), 1e-9);
  /* línea de la ficha → métrica del CSV */
  const CSV = { ventas: 'Ventas', ebit: 'Beneficio operativo (EBIT)', ni_reportado: 'Beneficio neto', bpa: 'BPA diluido', intereses: 'Gastos financieros (brutos)', impuestos: 'Impuesto sobre beneficios', da: 'Amortizaciones (D&A)', capex: 'Capex', caja: 'Caja y equivalentes', goodwill: 'Fondo de comercio', equity: 'Patrimonio neto (dominante)', fco: 'Flujo de caja operativo', sbc: 'Remuneración en acciones (SBC)', dividendos: 'Dividendos pagados', recompras: 'Recompras' };
  const NOM = { ventas: 'ventas', ebit: 'EBIT', ni_reportado: 'beneficio neto', bpa: 'BPA', intereses: 'intereses', impuestos: 'impuestos', da: 'amortizaciones', capex: 'capex', caja: 'caja', deuda: 'deuda', acciones: 'acciones', goodwill: 'fondo de comercio', equity: 'patrimonio', fco: 'flujo de caja operativo', sbc: 'pagos en acciones', dividendos: 'dividendos', recompras: 'recompras' };
  const LIN = Object.keys(NOM), VALORAN = ['ventas', 'ebit', 'ni_reportado', 'intereses', 'impuestos', 'da', 'capex', 'acciones', 'deuda', 'caja'];
  const normal = f => !!(f && f.hist && Array.isArray(f.anios) && Array.isArray(f.hist.ventas) && !V.isFin(f) && !(V.esFC && V.esFC(f)));

  /* Casillas vacías: {línea: [años]}. Los arrendamientos no se cuentan: con cuentas US GAAP se dejan fuera a propósito (el alquiler ya resta en el EBIT). */
  function huecos(f) {
    const o = {}; if (!normal(f)) return o;
    LIN.forEach(k => { const a = f.hist[k], v = f.anios.filter((y, i) => !(Array.isArray(a) && isN(a[i]))); if (v.length) o[k] = v.map(Number); });
    return o;
  }
  function fuenteCSV(e) {
    const dt = e && e.datos, m = dt && dt.metricas; if (!m || !Array.isArray(dt.anios)) return null;
    const h = {}, n = dt.anios.length, s = k => dt.anios.map((_, i) => ((m[k] || [])[i] != null && isN(m[k][i]) ? m[k][i] : null)); Object.keys(CSV).forEach(k => { h[k] = s(CSV[k]); });
    const tot = s('Deuda financiera total'), c = s('Deuda corto plazo'), l = s('Deuda largo plazo'); h.deuda = tot.map((x, i) => (x != null ? x : l[i] != null && c[i] != null ? l[i] + c[i] : null));
    h.acciones = h.ni_reportado.map((x, i) => (x > 0 && h.bpa[i] > 0 ? Math.round(x / h.bpa[i] * 10) / 10 : null));
    const ast = {}; Object.keys(CSV).forEach(k => { if ((dt.notas || {})[CSV[k]]) ast[k] = dt.notas[CSV[k]]; }); ['Deuda corto plazo', 'Deuda largo plazo', 'Deuda financiera total'].forEach(k => { if ((dt.notas || {})[k]) ast.deuda = dt.notas[k]; });
    return n ? { nombre: 'tus informes anuales', divisa: dt.divisa, anios: dt.anios.map(Number), hist: h, ast, estimadas: { acciones: 1 } } : null;
  }
  const fuenteSEC = j => (j && !j.error && j.hist && Array.isArray(j.anios) ? { nombre: 'cuentas oficiales (' + (/ESEF/i.test(j.fuente || '') ? 'ESEF' : 'SEC') + ')', divisa: j.divisa || 'USD', anios: j.anios.map(Number), hist: j.hist, ast: {}, estimadas: {} } : null);

  /* Rellena las casillas vacías de una ficha con una fuente. Comprobaciones: misma moneda; las ventas de ese año coinciden (±2 %; o ±8 % si el beneficio neto es el mismo) y al menos en dos años;
     y si la línea ya tenía cifras, la fuente tiene que usar la misma definición (coincide ±5 % en 3 de cada 4 años comunes). */
  function rellenar(f, s) {
    const out = []; if (!normal(f) || !s || !s.hist || !s.hist.ventas) return out;
    if (s.divisa && f.divisa && String(s.divisa).toUpperCase() !== String(f.divisa).toUpperCase()) return out;
    const off = L.desfaseSEC(f, s), pos = f.anios.map(a => s.anios.indexOf(Number(a) - off)), val = (k, i) => { const x = pos[i] < 0 ? null : (s.hist[k] || [])[pos[i]]; return isN(x) ? x : null; };
    const nr = Array.isArray(f.hist.ni_reportado) ? f.hist.ni_reportado : [], dos = i => isN(f.hist.ventas[i]) && val('ventas', i) != null;
    const casa = f.anios.map((a, i) => dos(i) && (rel(f.hist.ventas[i], val('ventas', i)) <= 0.02 || (rel(f.hist.ventas[i], val('ventas', i)) <= 0.08 && Math.abs(nr[i]) >= 20 && val('ni_reportado', i) != null && rel(nr[i], val('ni_reportado', i)) <= 0.006)));
    const comunes = f.anios.filter((a, i) => dos(i)).length, buenos = casa.filter(Boolean).length;
    if (buenos < 2 || buenos < 0.6 * comunes) return out;
    LIN.forEach(k => {
      if (k === 'ventas' || !Array.isArray(s.hist[k])) return; const a = Array.isArray(f.hist[k]) ? f.hist[k].slice() : []; while (a.length < f.anios.length) a.push(null);
      const com = f.anios.map((_, i) => i).filter(i => isN(a[i]) && val(k, i) != null); if (com.length && com.filter(i => rel(a[i], val(k, i)) <= 0.05).length < 0.75 * com.length) return;
      const ac = f.hist.acciones || [], bpaMal = i => k === 'bpa' && !(isN(ac[i]) && isN(nr[i]) && rel(nr[i] / ac[i], val(k, i)) <= 0.1);   // un BPA de antes de un split no casa con las acciones de la ficha
      const an = []; f.anios.forEach((y, i) => { if (!isN(a[i]) && casa[i] && val(k, i) != null && !bpaMal(i)) { a[i] = val(k, i); an.push(Number(y)); } });
      if (!an.length) return; f.hist[k] = a; f.conf = f.conf || {};
      f.conf[k] = s.ast[k] || s.estimadas[k] || f.conf[k] === 'E' && com.length ? 'E' : 'P'; out.push({ k, anios: an, de: s.nombre, ast: s.ast[k] || '' });
    });
    return out;
  }

  /* Correcciones que llegan por Drive: [{id, tk, fecha, pone:{línea:{año:v}}, pisa:{…}, confDe, verifica, ficha:{campo:valor}, crea:{ficha}, fuente, nota, aunVerificada}]. Cada una se aplica una vez. */
  function correcciones(d, lista) {
    d.ajustes = d.ajustes || {}; const ya = d.ajustes.parches = Array.isArray(d.ajustes.parches) ? d.ajustes.parches : [], hechas = [];
    (Array.isArray(lista) ? lista : []).forEach(p => {
      if (!p || !p.id || !p.tk || ya.indexOf(p.id) >= 0) return; let f = (d.fichas || {})[p.tk];
      if (!f && p.crea) { f = d.fichas[p.tk] = copia(p.crea); f.ticker = p.tk; ya.push(p.id); hechas.push(p.id); return; }
      if (!f || !f.hist || !f.anios) return;                                   // la ficha aún no existe: se aplicará cuando exista
      if (f.verificada && !p.aunVerificada) { ya.push(p.id); return; }
      (d.ajustes.copia_correcciones = d.ajustes.copia_correcciones || {})[p.tk] = copia(f); f.conf = f.conf || {};
      [['pone', false], ['pisa', true]].forEach(([t, pisa]) => Object.keys(p[t] || {}).forEach(k => {
        const a = f.hist[k] = Array.isArray(f.hist[k]) ? f.hist[k] : []; while (a.length < f.anios.length) a.push(null);
        Object.keys(p[t][k]).forEach(y => { const i = f.anios.map(Number).indexOf(Number(y)), v = p[t][k][y]; if (i >= 0 && (isN(v) || v === null && pisa) && (pisa || !isN(a[i]))) a[i] = v; });
        f.conf[k] = (p.confDe || {})[k] || 'P';
      }));
      (p.verifica || []).forEach(k => { f.conf[k] = (p.confDe || {})[k] || 'A'; });
      Object.keys(p.ficha || {}).forEach(k => { if (['hist', 'conf', 'anios', 'ticker', '__proto__'].indexOf(k) < 0) f[k] = copia(p.ficha[k]); });
      if (f._borrador && !L.lineasFaltantes(f).length && (p.verifica || []).length) delete f._borrador;
      f.notas = (f.notas || []).concat([(p.fecha || L.today()) + ' · ' + (p.nota || 'Corrección de datos.')]); if (p.fuente) f.fuentes = (f.fuentes || []).concat([p.fuente]);
      ya.push(p.id); hechas.push(p.id);
    });
    return hechas;
  }

  /* Carpeta de informes de una ficha, también de las que ya no están en cartera (la comprobación de ventas evita confundir empresas) */
  function carpetaDe(d, lista, tk) {
    const e = lista.find(x => x.tk === tk || (x.alt || []).indexOf(tk) >= 0); if (e) return e;
    const n = L.coreName((d.fichas[tk] || {}).nombre || ''); return n ? lista.find(x => { const c = L.coreName(x.nombre); return c && (c === n || n.indexOf(c + ' ') === 0); }) : null;
  }

  const MARCA = 'Repaso automático: ';
  /* Repasa todas las fichas. sec = {TK: contenido de datos/TK.json}. Devuelve {fichas:{TK:[…]}, casillas, correcciones} */
  function todo(d, sec) {
    const res = { fichas: {}, casillas: 0, correcciones: correcciones(d, d.informes && d.informes.correcciones) }, I = L.informes(d), lista = (I && I.lista) || [];
    Object.keys(d.fichas || {}).forEach(tk => {
      const f = d.fichas[tk]; if (!Object.keys(huecos(f)).length) return;
      const e = carpetaDe(d, lista, tk), h = rellenar(f, fuenteSEC((sec || {})[tk])).concat(rellenar(f, fuenteCSV(e))); if (!h.length) return;
      res.fichas[tk] = h; res.casillas += h.reduce((n, x) => n + x.anios.length, 0);
      const g = f.repaso = Array.isArray(f.repaso) ? f.repaso : []; h.forEach(x => g.push(Object.assign({ fecha: L.today() }, x)));
      const por = {}; g.forEach(x => { const c = NOM[x.k] + (x.ast ? '*' : ''); (por[x.de] = por[x.de] || {})[c] = (por[x.de][c] || []).concat(x.anios); });
      const rg = a => { const s = [...new Set(a)].sort((p, q) => p - q); return s.length > 1 ? s[0] + '–' + s[s.length - 1] : String(s[0]); }, ast = g.filter(x => x.ast);
      f.notas = (f.notas || []).filter(x => String(x).indexOf(MARCA) !== 0).concat([MARCA + Object.keys(por).map(de => Object.keys(por[de]).map(c => c + ' ' + rg(por[de][c])).join(', ') + ' (de ' + de + ')').join('; ') + '. Solo casillas que estaban vacías.' + (ast.length ? ' * ' + ast.map(x => NOM[x.k] + ': ' + x.ast).join(' · ') : '')]);
    });
    return res;
  }
  /* Lo que sigue faltando y de verdad se usa para valorar: {TK: {línea: años}} */
  function pendiente(d) { const o = {}; Object.keys(d.fichas || {}).forEach(tk => { const h = huecos(d.fichas[tk]), r = {}; VALORAN.forEach(k => { if (h[k]) r[k] = h[k]; }); if (Object.keys(r).length) o[tk] = r; }); return o; }
  return { huecos, rellenar, fuenteCSV, fuenteSEC, correcciones, todo, pendiente, NOM };
})();
if (typeof module !== 'undefined') module.exports = Repaso;
