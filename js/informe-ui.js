/* Informe de valoración (v90): un archivo .md con
   1) la base del método (docs/metodo_valoracion.md),
   2) lo valorado para cada empresa de la cartera y de la watchlist, con tus datos actuales,
   3) lo que falta para que la valoración y el cribado de cada empresa sean fiables.
   Se genera en el dispositivo con los datos que hay en él: no sale a ningún sitio salvo el archivo que descargas. */
(function () {
  const L = Logic, V = Val, U = window.UI, isN = V.isN;
  const D = () => Store.get(), hoy = () => L.today(), clone = o => JSON.parse(JSON.stringify(o));
  const ESC = ['conservador', 'pesimista', 'optimista'], EN = { conservador: 'Conservador', pesimista: 'Pesimista', optimista: 'Optimista' };
  const n2 = (v, d) => (isN(v) ? v.toLocaleString('es-ES', { minimumFractionDigits: d == null ? 2 : d, maximumFractionDigits: d == null ? 2 : d }) : '—');
  const pc = v => (isN(v) ? n2(v * 100, 1) + ' %' : '—'), xx = v => (isN(v) && v > 0 ? n2(v, 1) + 'x' : '—');
  const md = s => String(s == null ? '' : s).replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  const enCartera = (d, tk) => d.posiciones.some(p => L.tickerDe(d, p) === tk);
  const NOMCONF = { A: 'informe anual', P: 'fuente pública, sin contrastar', E: 'estimado' };
  const CRIT = ['ventas', 'ebit', 'da', 'impuestos', 'acciones', 'capex', 'caja', 'deuda'], CRITF = ['ni', 'equity', 'goodwill', 'dividendos', 'recompras', 'acciones'];
  const NOMB = { ventas: 'Ventas', ebit: 'EBIT', da: 'Amortización (D&A)', impuestos: 'Impuestos', acciones: 'Acciones', capex: 'Capex', caja: 'Caja', deuda: 'Deuda', ni: 'Beneficio neto', equity: 'Patrimonio', goodwill: 'Fondo de comercio', dividendos: 'Dividendos', recompras: 'Recompras', fcfa2s: 'FCFA2S', intereses: 'Intereses', minoritarios: 'Minoritarios' };

  function fichaCon(d, tk) { const f = clone(d.fichas[tk]), p = L.precioFicha(d, tk); f.precio = p.precio; f.fecha_precio = p.fecha; return f; }
  const escDe = (f, s) => Object.assign({}, V.defaults(f)[s], (f.escenarios || {})[s] || {});
  const evalCribado = tk => { try { return U.evaluarCribado ? U.evaluarCribado(tk) : null; } catch (e) { return null; } };

  /* ── 2 · Una empresa valorada ── */
  function empresa(d, tk, estado) {
    const A = d.ajustes, o = A.objetivo, m = A.minimo, f0 = d.fichas[tk], out = [];
    out.push('### ' + tk + ' — ' + md(f0.nombre || tk) + ' · ' + estado);
    let f; try { f = fichaCon(d, tk); } catch (e) { out.push('No se pudo valorar: ' + md(e.message)); return out.join('\n'); }
    const v = L.valoracion(d, tk); if (!v || v.error || v.noSoportado) { out.push('**No valorable ahora**: ' + md(v ? (v.error || 'método no soportado') : 'sin ficha') + '.'); return out.join('\n'); }
    const fin = V.isFin(f), fc = V.esFC(f), mo = V.esMO(f), sc = {}, R = {};
    ESC.forEach(s => { sc[s] = escDe(f, s); R[s] = V.proyectar(f, sc[s]); });
    const ref = R.conservador.cagr[5].ref, ver = ref == null ? 'No valorable con estos supuestos' : ref >= o / 100 ? (v.revisar ? 'Revisar: la compra depende de recuperar un múltiplo alto (' + md(v.avisoPrima) + ')' : 'Compra (supera tu objetivo)') : ref >= m / 100 ? 'Watchlist (sobre tu mínimo)' : 'Cara (bajo tu mínimo)';
    out.push('- **Veredicto**: ' + ver + ' · método: ' + (fin ? 'financiera (ROTE y P/TBV)' : fc ? 'FCFA2S' : mo ? 'margen objetivo' : 'múltiplos a 5 años (M14)') + (f.ciclica ? ' · cíclica' : ''));
    out.push('- **Precio**: ' + n2(f.precio) + ' ' + md(f.divisa) + ' (' + md(f.fecha_precio || 's/f') + ') · **Rentabilidad anual a 5 años**: conservador ' + pc(ref) + ', pesimista ' + pc(R.pesimista.cagr[5].ref) + ', optimista ' + pc(R.optimista.cagr[5].ref));
    out.push('- **Objetivo a 5 años** (conservador): ' + n2(R.conservador.po[5].ref) + ' · **entrada para tu ' + o + ' %**: ' + n2(v.entrada) + ' · **máximo para tu ' + m + ' %**: ' + n2(v.max));
    const vu = L.valoracionUsuario(d, tk, f, sc.conservador);
    if (vu) out.push('- **Con tu PER ' + n2(vu.per, 1) + '**: ' + pc(vu.ref) + ' anual · objetivo ' + n2(vu.objetivo) + ' · entrada ' + n2(vu.entrada) + ' · máximo ' + n2(vu.max));
    /* supuestos */
    const P = fin ? [['rote', 'ROTE', 1], ['pdiv', 'Dividendos (% bº)', 1], ['prec', 'Recompras (% bº)', 1], ['per', 'PER', 0], ['ptbv', 'P/TBV', 0]] : fc ? [['g', 'Crecimiento FCFA2S', 1], ['acc', 'Acciones/año', 1], ['pfcf', 'P/FCFA2S', 0]] :
      [['g', 'Crecimiento ventas', 1], ['m', 'Margen EBIT', 1], ['t', 'Impuestos', 1], ['acc', 'Acciones/año', 1], ['per', 'PER', 0], ['pfcf', 'P/FCF', 0], ['ev_ebitda', 'EV/EBITDA', 0], ['ev_ebit', 'EV/EBIT', 0]];
    const man = (s, k) => !!(f.escenarios && f.escenarios[s] && isN(f.escenarios[s][k]));
    out.push('', '| Supuesto | ' + ESC.map(s => EN[s]).join(' | ') + ' |', '|---|---|---|---|');
    P.forEach(([k, n, pct]) => out.push('| ' + n + ' | ' + ESC.map(s => (pct ? pc(sc[s][k]) : xx(sc[s][k])) + (man(s, k) ? ' ✎' : '')).join(' | ') + ' |'));
    if (P.some(([k]) => ESC.some(s => man(s, k)))) out.push('', '✎ = puesto a mano.'); else out.push('');
    /* múltiplos y contrastes */
    const mh = f.mult_hist || {}, origen = f.mult_hist_manual ? 'a mano (' + md(f.mult_hist_manual.fuente || '') + ', ' + md(f.mult_hist_manual.fecha || '') + ')' : f.mult_hist_auto ? 'propios ' + md((f.mult_hist_auto.anios || [])[0] || '') + '–' + md((f.mult_hist_auto.anios || []).slice(-1)[0] || '') : f.mult_hist ? 'de una IA o importados' : 'genéricos (provisional)';
    out.push('- **Múltiplos históricos**: PER ' + xx(mh.per) + ', P/FCF ' + xx(mh.pfcf) + ', EV/EBITDA ' + xx(mh.ev_ebitda) + ', EV/EBIT ' + xx(mh.ev_ebit) + ' · origen: ' + origen);
    try { const a = V.actuales(f); out.push('- **Hoy**: PER ' + xx(a.per) + ', P/FCF ' + xx(a.pfcf) + (fin ? ', P/TBV ' + xx(a.ptbv) : ', EV/EBITDA ' + xx(a.ev_ebitda) + ', EV/EBIT ' + xx(a.ev_ebit))); } catch (e) { /* sin múltiplos de hoy */ }
    if (!fin && !fc && !mo) {
      const c = [];
      try { const e = V.epv(f, sc.conservador); if (e && isN(e.respaldo)) c.push('EPV sin crecimiento ' + n2(e.valor) + ' (respalda el ' + n2(Math.max(0, e.respaldo) * 100, 0) + ' % del precio)'); } catch (e) { }
      try { const j = V.perJustificado(f, sc.conservador); if (j) c.push('PER justificado por su ROIC ' + xx(j.per) + ' (ROIC ' + n2(j.roic * 100, 0) + ' %)'); } catch (e) { }
      try { const vm = V.valorMultiplo(f); if (vm && !vm.sinBeneficio) c.push('valor a su múltiplo de siempre ' + n2(vm.valor) + ' (' + md(vm.nivel) + ')'); } catch (e) { }
      try { const dc = V.dcfInverso(f, 0.10, 0.03); if (dc) c.push('el precio descuenta un crecimiento del FCF de ' + (dc.g == null ? 'más del 60 %' : pc(dc.g)) + ' anual 10 años'); } catch (e) { }
      if (c.length) out.push('- **Contrastes**: ' + c.join(' · '));
    }
    try { const al = V.realismo(f, sc.conservador, 'conservador', V.actuales(f)).filter(x => x.nivel === 'r'); if (al.length) out.push('- **Avisos del conservador**: ' + al.map(x => md(x.txt)).join(' · ')); } catch (e) { }
    const cr = d.cribado && d.cribado[tk] ? evalCribado(tk) : null;
    if (cr) { const rojos = (cr.criterios || []).filter(x => x.estado === 'r').map(x => md(x.nombre)); out.push('- **Cribado**: ' + md(cr.veredicto) + (rojos.length ? ' · en rojo: ' + rojos.join(', ') : '')); }
    else out.push('- **Cribado**: sin cribado');
    out.push('- **Fiabilidad de los datos**: ' + (isN(v.puntuacion) ? v.puntuacion + '/100' : '—') + ' (' + md({ profunda: 'contrastada', rapida: 'sin estimados, falta contrastar', 'rapida-estimada': 'con datos estimados' }[v.nivelDatos] || v.nivelDatos || '—') + ')' + (f.notas && f.notas.length ? ' · última nota: ' + md(f.notas[f.notas.length - 1]).slice(0, 220) : ''));
    return out.join('\n');
  }

  /* ── 3 · Lo que falta para que una empresa sea fiable ── */
  function faltantes(d, tk, cal) {
    const res = [], f0 = d.fichas[tk], c = d.cribado && d.cribado[tk];
    if (f0) {
      const falta = V.isFin(f0) ? [] : L.lineasFaltantes(f0); if (falta.length)   /* las financieras no usan EBIT, capex ni caja */ res.push('Valoración · faltan líneas enteras: ' + falta.join(', '));
      const fin = V.isFin(f0), crit = fin ? CRITF : V.esFC(f0) ? ['fcfa2s', 'acciones', 'caja', 'deuda'] : CRIT, h = f0.hist || {}, conf = f0.conf || {};
      const sinUlt = crit.filter(k => !(Array.isArray(h[k]) && isN(h[k][h[k].length - 1]))); if (sinUlt.length) res.push('Valoración · sin dato del último ejercicio (' + (f0.anio_base || '') + '): ' + sinUlt.map(k => NOMB[k] || k).join(', '));
      const est = crit.filter(k => (conf[k] || 'E') === 'E'), pub = crit.filter(k => conf[k] === 'P');
      if (est.length) res.push('Valoración · líneas estimadas (contrastar con el informe anual): ' + est.map(k => NOMB[k] || k).join(', '));
      if (pub.length) res.push('Valoración · líneas de fuente pública sin contrastar con el informe anual: ' + pub.map(k => NOMB[k] || k).join(', '));
      if (!f0.mult_hist && !V.esFC(f0) && !V.esMO(f0)) res.push('Valoración · sin múltiplos históricos (usa genéricos 15/15/9/11): «Calcular múltiplos propios» o «Múltiplos históricos»');
      const q = (cal || []).find(x => x.tk === tk);
      if (q && q.problemas) q.problemas.filter(i => i.nivel === 'r' || i.nivel === 'y').forEach(i => res.push('Valoración · ' + (i.nivel === 'r' ? '⚠ ' : '') + md(i.txt)));
    } else res.push('Valoración · no tiene ficha: créala en Valoración («Nueva ficha») o desde el cribado');
    if (c) {
      const cr = evalCribado(tk);
      if (cr) { const nd = (cr.criterios || []).filter(x => x.estado === 'n'); if (nd.length) res.push('Cribado · sin dato en: ' + nd.map(x => md(x.nombre) + (x.valor && x.valor !== 'Sin dato' ? ' (' + md(x.valor) + ')' : '')).join(', ')); }
      if (c.fecha_datos) { const dd = L.diasDesde(c.fecha_datos, hoy()); if (dd != null && dd > 180) res.push('Cribado · datos de hace ' + dd + ' días (' + c.fecha_datos + '): actualízalos'); }
    } else res.push('Cribado · sin cribado: pásala por el cribado (Cribado → añadir)');
    return res;
  }

  async function generar() {
    const d = D(), A = d.ajustes, out = [], fecha = hoy();
    out.push('# Mi Cartera · Informe de valoración', '', 'Generado el ' + fecha + ' con los datos de este dispositivo. Objetivo ' + A.objetivo + ' % anual, mínimo ' + A.minimo + ' %.', '');
    /* 1 · base */
    let base = null; try { const r = await fetch('docs/metodo_valoracion.md', { cache: 'no-cache' }); if (r.ok) base = await r.text(); } catch (e) { base = null; }
    out.push('# Parte 1 · Base de las valoraciones', '');
    if (base) out.push(base.replace(/^# /gm, '## ').replace(/^(#+) Comparación/m, '$1 Comparación'));
    else out.push('No se pudo leer el documento del método (sin conexión). Está en docs/metodo_valoracion.md del repositorio.');
    /* 2 · cartera y watchlist */
    const tks = Object.keys(d.fichas || {}), cart = tks.filter(tk => enCartera(d, tk)).sort(), watch = tks.filter(tk => !enCartera(d, tk) && (d.fichas[tk].estado || 'watchlist') !== 'candidata').sort();
    out.push('', '# Parte 2 · Lo valorado: cartera y watchlist', '', '## En cartera (' + cart.length + ')', '');
    cart.forEach(tk => out.push(empresa(d, tk, 'en cartera'), ''));
    const sinFicha = d.posiciones.filter(p => !L.tickerDe(d, p) || !d.fichas[L.tickerDe(d, p)]);
    if (sinFicha.length) out.push('Posiciones sin ficha de valoración: ' + sinFicha.map(p => md(p.empresa) + (p.ticker ? ' (' + md(p.ticker) + ')' : '')).join(', ') + '.', '');
    out.push('## Watchlist (' + watch.length + ')', '');
    watch.forEach(tk => out.push(empresa(d, tk, 'watchlist'), ''));
    /* 3 · faltantes */
    let cal = []; try { cal = L.calidadFichas(d, fecha, {}); } catch (e) { cal = []; }
    const todas = [...new Set(tks.concat(Object.keys(d.cribado || {})).concat(d.posiciones.map(p => L.tickerDe(d, p)).filter(Boolean)))].sort();
    out.push('# Parte 3 · Datos que faltan para que la valoración y el cribado sean fiables', '', 'Por empresa (todas las fichas y cribados). Las que no aparecen están completas.', '');
    let n = 0;
    todas.forEach(tk => { const r = faltantes(d, tk, cal); if (!r.length) return; n++; const nom = (d.fichas[tk] && d.fichas[tk].nombre) || (d.cribado[tk] && d.cribado[tk].nombre) || tk;
      out.push('### ' + tk + ' — ' + md(nom) + (enCartera(d, tk) ? ' · en cartera' : ''), ...r.map(x => '- ' + x), ''); });
    if (!n) out.push('Nada pendiente: todas las empresas tienen los datos completos.');
    return out.join('\n');
  }
  U.informeValoracion = generar;
  U.descargarInforme = async () => {
    try { const t = await generar(), a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/markdown;charset=utf-8' })); a.download = 'informe-valoracion-' + hoy() + '.md'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); U.toast('Informe descargado'); return t; }
    catch (e) { console.error(e); U.toast('No se pudo generar el informe: ' + e.message); return null; }
  };
})();
