/* Pestaña Valoración: precio objetivo a 5 años, escenarios editables, control de realismo y fichas (crear, editar, importar).
   Usa el motor Val (M14) sin cambios. Las fichas viven en datos.json → fichas{TICKER} y se sincronizan con Drive. */
(function () {
  const L = Logic, V = Val, U = window.UI, { esc, nf } = U;
  const pc = v => (typeof v === 'number' && isFinite(v)) ? nf(v * 100, 1) + ' %' : '—';
  var isN = V.isN, ESC = ['conservador', 'pesimista', 'optimista'], ENAME = { conservador: 'Conservador', pesimista: 'Pesimista', optimista: 'Optimista' };
  const LINES = [['ventas', 'Ventas'], ['ebit', 'EBIT'], ['extra', 'Extraordinarios dentro del EBIT (+ ganancia, − cargo)'], ['da', 'D&A (del cash flow)'], ['intereses', 'Intereses (coste en positivo)'], ['impuestos', 'Impuestos'], ['minoritarios', 'Minoritarios'], ['otros', 'Otros: participadas y pensiones'],
    ['acciones', 'Acciones diluidas (M)'], ['capex', 'CAPEX'], ['leases', 'Pago de leases'], ['caja', 'Caja e inversiones CP'], ['deuda', 'Deuda financiera'], ['leases_deuda', 'Deuda por leases'], ['goodwill', 'Goodwill'], ['equity', 'Patrimonio (matriz)'], ['ni_reportado', 'Beneficio neto reportado (control)']];
  const LINES_FIN = [['ni', 'Beneficio neto (ordinarios)'], ['extra', 'Extraordinarios tras impuestos'], ['equity', 'Patrimonio (matriz)'], ['goodwill', 'Goodwill'], ['intangibles', 'Otros intangibles'], ['preferentes', 'Preferentes'],
    ['dividendos', 'Dividendos pagados'], ['recompras', 'Recompras'], ['acciones', 'Acciones diluidas (M)'], ['deuda', 'Deuda financiera (arrendadores)'], ['acciones_cierre', 'Acciones al cierre (opcional)'], ['emisiones', 'Emisiones de capital (opcional)']];
  const LINES_FC = [['fcfa2s', 'FCFA2S (flujo libre para el accionista, neto de minoritarios)']].concat(LINES);
  const linesOf = f => (f.tipo && f.tipo !== 'industrial') ? LINES_FIN : f.metodo === 'fcfa2s' ? LINES_FC : LINES;
  const D = () => Store.get(), hoy = () => L.today(), clone = o => JSON.parse(JSON.stringify(o));
  let sel = null, filtro = '', abiertos = { esc: 1, res: 1, real: 1, dat: 0, fit: 1, proj: 0 };

  const enCartera = tk => D().posiciones.some(p => L.tickerDe(D(), p) === tk);
  const estadoDe = tk => enCartera(tk) ? 'cartera' : (D().fichas[tk].estado === 'candidata' ? 'candidata' : 'watchlist');
  const fichaCon = tk => { const d = D(), f = d.fichas[tk], p = L.precioFicha(d, tk); return Object.assign(clone(f), { precio: p.precio, fecha_precio: p.fecha }); };
  const escDe = (f, s) => Object.assign({}, V.defaults(f)[s], (f.escenarios || {})[s] || {});
  const tono = (v, a) => v == null ? '' : v >= a.umbral_barata / 100 ? 'ok' : v <= a.umbral_cara / 100 ? 'bad' : '';

  /* ───── Datos públicos de la SEC: últimos 12 meses y último ejercicio (datos/resumen.json, lo genera el workflow semanal) ───── */
  let SECR = null, secCarga = false;
  /* Histórico de precios de cierre (datos/precios_anuales.json, lo genera el workflow semanal): base de los múltiplos propios de cada empresa */
  let HIST = null, histCarga = false;
  function cargarHist() { if (HIST || histCarga) return; histCarga = true; fetch('datos/precios_anuales.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(j => { HIST = j || { simbolos: {} }; U.render(); }).catch(() => { HIST = { simbolos: {} }; }); }
  const nPc = v => (isN(v) ? nf(v * 100, 1) + ' %' : '—');
  function calidadHtml(d) {
    cargarHist(); const prov = Object.keys(d.fichas).filter(k => L.provisional(d.fichas[k])), auto = Object.keys(d.ajustes.mult_auto || {}), aud = L.auditoriaDivisas(d).filter(x => x.nivel !== 'i'); let h = '';
    if (prov.length || auto.length) h += '<div class="card" style="padding:10px 12px;margin:8px 0"><b>Múltiplos de salida</b><p class="small" style="margin:4px 0">' + (prov.length ? '<span class="c-y">' + prov.length + ' fichas usan múltiplos genéricos (15x/15x/9x/11x), provisional:</span> ' + esc(prov.slice(0, 14).join(', ')) + (prov.length > 14 ? '…' : '') + '.' : 'Todas las fichas tienen múltiplos propios.') + (auto.length ? ' ' + auto.length + ' calculados automáticamente del histórico de precios.' : '') + '</p><div class="tools">' +
      (prov.length ? '<button class="btn sm" data-v="multglobal">Calcular múltiplos propios</button>' : '') + (auto.length ? '<button class="btn sec sm" data-v="deshacermult">Deshacer los automáticos</button>' : '') + '</div>' + (prov.length && HIST && !Object.keys(HIST.simbolos || {}).length ? '<p class="small mut" style="margin:4px 0 0">Aún no hay histórico de precios: lanza el workflow «Histórico de precios» en GitHub Actions (o espera al domingo).</p>' : '') + '</div>';
    if (aud.length) h += '<details class="card" style="padding:10px 12px;margin:8px 0"><summary><b>Auditoría de divisas y precios</b> <span class="mut small">' + aud.filter(x => x.nivel === 'r').length + ' graves · ' + aud.filter(x => x.nivel === 'y').length + ' avisos</span></summary>' + aud.map(x => '<div class="small" style="margin:6px 0"><span class="pill ' + (x.nivel === 'r' ? 'bad' : 'warn') + '">' + esc(x.tk) + '</span> ' + esc(x.txt) + '</div>').join('') + '</details>';
    return h;
  }
  /* ───── Calidad de fichas: panel único con la acción al lado de cada problema ───── */
  let CAL = [];
  function calCtx(d) { cargarSEC(); return { hist: HIST, secListo: !!SECR, sec: (tk, f) => secDe(tk, f), secEntrada: tk => (SECR ? L.claves(d, tk).map(c => SECR[c]).find(Boolean) : undefined) }; }
  const calDe = tk => CAL.find(x => x.tk === tk);
  const NV = { r: ['bad', 'poco fiable'], y: ['warn', 'revisar'], ok: ['', 'fiable'] };
  const calPill = tk => { const c = calDe(tk); return c && c.nivel !== 'ok' ? ' <span class="pill ' + NV[c.nivel][0] + '">' + NV[c.nivel][1] + '</span>' : ''; };
  const issueHtml = (k, p) => '<li class="small" style="margin:5px 0"><span class="c-' + (p.nivel === 'r' ? 'r' : p.nivel === 'y' ? 'y' : 'g') + '">●</span> ' + esc(p.txt) + (p.acc ? ' <button class="btn ' + (p.nivel === 'i' ? 'sec ' : '') + 'sm" data-v="cal" data-k="' + esc(k) + '" data-ac="' + p.acc + '">' + esc(p.accTxt || 'Hacerlo') + '</button>' : '') + '</li>';
  function panelCalidad(d) {
    CAL = L.calidadFichas(d, hoy(), calCtx(d)); const n = x => CAL.filter(c => c.nivel === x).length, mal = CAL.filter(c => c.nivel !== 'ok');
    if (!CAL.length) return '';
    return '<div class="card" style="padding:10px 12px;margin:8px 0"><b>Calidad de las fichas</b> <span class="small"><span class="pill bad">' + n('r') + ' poco fiables</span> <span class="pill warn">' + n('y') + ' a revisar</span> <span class="pill">' + n('ok') + ' fiables</span></span>' +
      '<p class="small mut" style="margin:4px 0">Se recalcula sola con cada cambio. Cada aviso trae el botón que lo arregla (o lo prepara); nada se aplica sin enseñarte antes el efecto.</p>' +
      (mal.length ? mal.map(c => '<details class="cal-f" style="margin:4px 0"' + (c.nivel === 'r' ? ' open' : '') + '><summary><span class="pill ' + NV[c.nivel][0] + '">' + esc(c.tk) + '</span> <span class="small">' + esc(c.nombre) + ' · ' + NV[c.nivel][1] + ' · ' + c.score + '/100 · ' + c.problemas.filter(p => p.nivel !== 'i').length + ' aviso(s)</span></summary><ul style="margin:4px 0 6px;padding-left:4px;list-style:none">' + c.problemas.map(p => issueHtml(c.tk, p)).join('') + '</ul></details>').join('') : '<p class="small c-g" style="margin:6px 0 0">Todas las fichas están en buen estado.</p>') + '</div>';
  }
  function fichaCalidad(tk) {
    CAL = L.calidadFichas(D(), hoy(), calCtx(D())); const c = calDe(tk); if (!c) return '';
    if (!c.problemas.length) return '<p class="small" style="margin:8px 0"><span class="pill">fiable</span> ' + c.score + '/100 · sin avisos de calidad.</p>';
    return '<div class="card" style="padding:10px 12px;margin:8px 0"><b>Calidad de esta ficha</b> <span class="pill ' + NV[c.nivel][0] + '">' + NV[c.nivel][1] + '</span> <span class="small mut">' + c.score + '/100</span><ul style="margin:6px 0 0;padding-left:4px;list-style:none">' + c.problemas.map(p => issueHtml(tk, p)).join('') + '</ul></div>';
  }
  function soloFcfDlg(tk) {
    const d = D(), pv = L.previsualizarSoloFcf(d, tk), ds = pv && pv.distorsion;
    U.dlg('<h2>Valorar ' + esc(tk) + ' solo con el flujo de caja</h2><p class="small">Cuando el beneficio contable se aleja del flujo de caja (extraordinarios, amortizaciones de compra, participadas), el PER y el EV/EBITDA arrastran esa distorsión. Con este método el valor de salida se calcula <b>solo con P/FCF</b> (múltiplo propio de la ficha) y se ignoran PER, EV/EBITDA y EV/EBIT.</p>' +
      (ds ? '<div class="tw"><table class="tbl"><thead><tr><th>Año</th><th>Benef. neto</th><th>FCF</th><th>FCF / beneficio</th></tr></thead><tbody>' + ds.serie.map(x => '<tr><td>' + esc(x.anio) + '</td><td>' + nf(x.ni, 0) + '</td><td>' + nf(x.fcf, 0) + '</td><td>' + (x.ratio == null ? '—' : nf(x.ratio, 2) + 'x') + '</td></tr>').join('') + '</tbody></table></div>' : '') +
      '<p><b>Rentabilidad a 5 años (escenario conservador):</b> ' + nPc(pv && pv.antes) + ' → <b>' + nPc(pv && pv.despues) + '</b></p><p class="small mut">Es reversible desde la propia ficha («Volver al método normal»).</p>' +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="v-sf-ok">Aplicar</button></div>', dd => {
        dd.querySelector('#v-sf-ok').onclick = () => { L.aplicarSoloFcf(d, tk, true); Store.save(); dd.querySelector('[data-a="cerrar"]').click(); U.render(); U.toast('Método de flujo de caja aplicado a ' + tk); };
      });
  }
  async function cifras12Accion(tk) {
    const d = D(), ent = SECR && L.claves(d, tk).map(c => SECR[c]).find(Boolean);
    if (ent && !ent.error) {   // en la SEC: el workflow descarga las cifras; se ven al recargar
      const l = await DatosWeb.lanzar(tk);
      if (l.sinToken) return U.toast('Falta el token de GitHub (botón ↻ Actualizar precios de la cabecera). Debe tener permisos Contents y Actions: Read and write.');
      return U.toast(l.ok ? 'Pedido a la SEC. En 1–2 minutos aparecen los últimos 12 meses (recarga la pestaña).' : (l.msg || 'No se pudo lanzar la descarga'));
    }
    if (U.cifras12) U.cifras12(tk); else U.toast('No se pudo abrir el diálogo de cifras');   // fuera de la SEC: IA o manual (mismo flujo de Resultados)
  }
  /* Abre la ficha, despliega la sección (o busca el elemento v-<id>), baja hasta ella y la resalta un momento */
  const SECCION_DE = { dcf: 'real' };   // elementos que viven dentro de una sección plegable
  let destino = null;   // {k, id, hasta}: si la ficha se redibuja al llegar datos (SEC, histórico), se vuelve a llevar ahí
  const buscaDestino = id => document.getElementById('v-' + id) || document.querySelector('[data-v-sec="' + (SECCION_DE[id] || id) + '"]');
  function marcaDestino(suave) {
    const e = destino && sel === destino.k && buscaDestino(destino.id); if (!e) return false;
    if (e.tagName === 'DETAILS') e.open = true; else { const p = e.closest('details'); if (p) p.open = true; }
    e.scrollIntoView({ block: 'center', behavior: suave ? 'smooth' : 'auto' }); e.classList.add('resalta'); return true;
  }
  U.trasRender.push(() => { if (destino && Date.now() < destino.hasta) marcaDestino(false); else destino = null; });
  function irA(k, id) {
    sel = k; abiertos[SECCION_DE[id] || id] = 1; destino = { k, id, hasta: Date.now() + 4000 }; U.render();
    if (!marcaDestino(true)) { destino = null; window.scrollTo(0, 0); U.toast('Esa parte no aparece ahora en la ficha de ' + k); }
  }
  function accionCal(k, ac) {
    const d = D();
    if (ac === 'multpropios') return calcularMult([k]);
    if (ac === 'solofcf') return soloFcfDlg(k);
    if (ac === 'quitarsolofcf') { L.aplicarSoloFcf(d, k, false); Store.save(); return restore(() => {}), U.toast('Vuelve el método normal en ' + k); }
    if (ac === 'cifras12') return cifras12Accion(k);
    if (ac === 'precioauto') return precioAuto(k);
    if (ac.indexOf('ver:') === 0 || ac === 'avisos') return irA(k, ac === 'avisos' ? 'dat' : ac.slice(4));   // ir a una parte de la ficha (sección plegable o línea concreta)
    sel = k; U.render(); window.scrollTo(0, 0);
    if (ac === 'borrador') return borradorDlg(k);
    if (ac === 'multguia') return multGuiaDlg(k);
    if (ac === 'precio') precioDlg(); else if (ac === 'nuevoej') nuevoEjercicio(k);
  }
  /* El precio sale del feed automático: aquí solo se reactiva el símbolo si estaba en pausa y se pide refrescar; a mano solo si no hay forma */
  async function precioAuto(k) {
    if (U.actualizarPrecios) return U.actualizarPrecios(k);
    sel = k; U.render(); precioDlg();
  }
  function borradorDlg(tk) {
    const d = D(), f = d.fichas[tk], falta = L.lineasFaltantes(f), conf = f.conf || {}, ks = Object.keys(conf), noA = ks.filter(x => conf[x] !== 'A').length;
    U.dlg('<h2>Verificar ' + esc(tk) + '</h2><p class="small">La ficha se creó leyendo los informes y nadie la ha contrastado. Para quitarle el aviso de borrador:</p><ol class="small">' +
      '<li><b>Completar lo que falta</b>: ' + (falta.length ? esc(falta.join(', ')) : 'nada, todas las series están') + '.</li>' +
      '<li><b>Contrastar</b> las cifras con una segunda fuente (SEC si cotiza en EE. UU.; si no, una IA que busque en páginas financieras y devuelva las fuentes).</li>' +
      '<li><b>Marcar como verificada</b> cuando estés conforme' + (ks.length ? ' (' + (ks.length - noA) + ' de ' + ks.length + ' líneas ya tienen fuente primaria)' : '') + '.</li></ol>' +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cerrar</button>' + (f.divisa === 'USD' ? '<button class="btn sec" id="bd-sec">Contrastar con la SEC</button>' : '') + '<button class="btn sec" id="bd-ia">Completar con una IA</button><button class="btn" id="bd-ok"' + (falta.length ? ' disabled title="Faltan series"' : '') + '>Marcar verificada</button></div>', dd => {
      const cerrar = () => dd.querySelector('[data-a="cerrar"]').click();
      const a = dd.querySelector('#bd-sec'); if (a) a.onclick = () => { cerrar(); sel = tk; U.render(); contrasteSEC(tk); };
      dd.querySelector('#bd-ia').onclick = () => { cerrar(); sel = tk; U.render(); lineasIA(tk); };
      dd.querySelector('#bd-ok').onclick = () => { if (L.lineasFaltantes(f).length) return; delete f._borrador; f.notas = (f.notas || []).concat(['Verificada a mano el ' + hoy()]); U.guardar({ ok: true, msg: 'Ficha marcada como verificada' }); cerrar(); };
    });
  }
  /* Múltiplos de salida sin histórico propio: 1) copiar el prompt, 2) pegar la respuesta de la IA (la app saca las medianas y rellena), 3) revisar y guardar */
  function multGuiaDlg(tk) {
    const d = D(), f = d.fichas[tk], m = f.mult_hist || {}, g = { per: 15, pfcf: 15, ev_ebitda: 9, ev_ebit: 11 };
    const K = [['per', 'PER'], ['pfcf', 'P/FCF'], ['ev_ebitda', 'EV/EBITDA'], ['ev_ebit', 'EV/EBIT']];
    const prompt = 'Necesito los múltiplos que el mercado pagó por ' + (f.nombre || tk) + ' (' + tk + ') al cierre de cada ejercicio de los últimos 8-10 años: PER, P/FCF, EV/EBITDA y EV/EBIT. Busca tú en páginas financieras (informes anuales, Macrotrends, Morningstar, Investing, la propia web de la empresa) y calcula con precio de cierre del ejercicio y cifras reportadas. ' +
      'Devuelve al final un bloque JSON {"anios":[...],"per":[...],"pfcf":[...],"ev_ebitda":[...],"ev_ebit":[...],"fuentes":["url"],"dudas":[]}, con un valor por año en el mismo orden que "anios" y null donde no puedas verificarlo. No inventes ningún valor.';
    let ia = null;   // lo último leído de la respuesta pegada
    const pista = ia => K.filter(([k]) => ia.mult[k]).map(([k, n]) => { const x = ia.mult[k]; return '<span class="mg-chip"><b>' + n + ' ' + nf(x.mediana, 1) + 'x</b>' + (x.serie && x.n ? '<span>' + x.n + ' año' + (x.n > 1 ? 's' : '') + (x.n > 1 ? ' · ' + nf(x.min, 1) + '–' + nf(x.max, 1) : '') + '</span>' : '<span>mediana dada</span>') + '</span>'; }).join('');
    const avisos = ia => {
      const a = [], pocos = K.filter(([k]) => ia.mult[k] && ia.mult[k].serie && ia.mult[k].n < 4).map(x => x[1]), falta = K.filter(([k]) => !ia.mult[k]).map(x => x[1]), desc = K.filter(([k]) => ia.mult[k] && ia.mult[k].descartados).map(([k, n]) => n + ' (' + ia.mult[k].descartados + ')');
      if (falta.length) a.push('Sin dato de ' + falta.join(', ') + ': se queda el genérico.');
      if (pocos.length) a.push('Pocos años en ' + pocos.join(', ') + ': la mediana es poco fiable.');
      if (desc.length) a.push('Descartados por negativos o absurdos: ' + desc.join(', ') + '.');
      if (K.some(([k]) => ia.mult[k] && ia.mult[k].mediana > 40)) a.push('Hay un múltiplo por encima de 40x: revísalo antes de guardar.');
      if (!ia.fuentes.length) a.push('La respuesta no trae enlaces a sus fuentes: compruébalos.');
      ia.dudas.slice(0, 4).forEach(x => a.push('La IA avisa: ' + x));
      return a.length ? '<ul class="mg-av">' + a.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '';
    };
    U.dlg('<div class="aj-cab"><div><h2>Múltiplos de salida</h2><span class="mut small">' + esc(tk) + (f.nombre ? ' · ' + esc(f.nombre) : '') + '</span></div><button type="button" class="icon-x" data-a="cerrar" aria-label="Cerrar">✕</button></div>' +
      '<p class="aj-ayuda">Lo que el mercado suele pagar por la empresa: el valor a 5 años sale de multiplicar por ellos. Se usan <b>medianas de varios años</b>, no el último.' + (HIST && HIST.simbolos && HIST.simbolos[tk] ? '' : ' Con histórico de precios de ' + esc(tk) + ', la app los calculará sola.') + '</p>' +
      '<section class="aj"><h3><span class="paso">1</span>Pide los datos a una IA</h3><p class="aj-ayuda">Una que busque en internet (Claude, ChatGPT…).</p>' +
        '<div class="aj-bt"><button class="btn" id="mg-cp">Copiar prompt</button></div><details class="mg-txt small"><summary><span>Ver el texto</span></summary><textarea id="mg-p" readonly rows="6">' + esc(prompt) + '</textarea></details></section>' +
      '<section class="aj"><h3><span class="paso">2</span>Pega su respuesta</h3><p class="aj-ayuda">Toda, aunque traiga texto: la app busca los múltiplos y calcula las medianas.</p>' +
        (navigator.clipboard && navigator.clipboard.readText ? '<div class="aj-bt"><button class="btn" id="mg-pg">Pegar respuesta</button></div>' : '') + '<textarea id="mg-r" rows="3" placeholder="…o pégala aquí a mano"></textarea><div id="mg-res" aria-live="polite"></div></section>' +
      '<section class="aj"><h3><span class="paso">3</span>Revisa y guarda</h3><div class="f2">' + K.map(([k, n]) => U.campo('mg-' + k, n, m[k] != null && m[k] !== g[k] ? String(m[k]).replace('.', ',') : '', 'text', 'inputmode="decimal" autocomplete="off" placeholder="' + g[k] + ' (genérico)"')).join('') + '</div>' +
        '<p class="aj-ayuda">Vacío = se queda el genérico. Son prudentes para una empresa media; en una cíclica o de bajo crecimiento, mejor 2–3 puntos menos, nunca más sin un histórico que lo apoye.</p></section>' +
      (f.mult_hist_manual ? '<p class="aj-ayuda">Ahora: puestos a mano el ' + esc(f.mult_hist_manual.fecha || '') + ' (' + esc(f.mult_hist_manual.fuente || '') + '). <button class="btn sec sm" id="mg-auto">Volver a los ' + (f.mult_hist_previo && f.mult_hist_previo.auto ? 'calculados' : f.mult_hist_previo && f.mult_hist_previo.mult ? 'anteriores' : 'genéricos') + '</button></p>' : '') +
      '<div class="aj-pie"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="mg-ok">Guardar</button></div>', dd => {
      const au = dd.querySelector('#mg-auto'); if (au) au.onclick = () => { ctrl.listo(); U.conDeshacer(() => {
        const ff = D().fichas[tk], pv = ff.mult_hist_previo; delete ff.mult_hist_manual; delete ff.mult_hist_previo;
        if (pv && pv.mult) ff.mult_hist = pv.mult; else delete ff.mult_hist; if (pv && pv.auto) ff.mult_hist_auto = pv.auto;
        return { ok: true, msg: 'Múltiplos: vuelven a los ' + (pv && pv.auto ? 'calculados' : pv && pv.mult ? 'anteriores' : 'genéricos') };
      }); };
      const res = dd.querySelector('#mg-res');
      const leer = () => {
        const t = dd.querySelector('#mg-r').value; if (!t.trim()) { ia = null; res.innerHTML = ''; return; }
        try { ia = L.multiplosDeIA(t); } catch (e) { ia = null; res.innerHTML = '<p class="mg-err">' + esc(e.message) + '</p>'; return; }
        K.forEach(([k]) => { const inp = dd.querySelector('#mg-' + k); if (ia.mult[k]) { inp.value = String(ia.mult[k].mediana).replace('.', ','); inp.classList.add('mg-auto'); } });
        res.innerHTML = '<p class="mg-ok">✓ Rellenado abajo con las medianas' + (ia.anios.length ? ' de ' + ia.anios.length + ' ejercicios (' + esc(ia.anios[0]) + '–' + esc(ia.anios[ia.anios.length - 1]) + ')' : '') + (ia.fuentes.length ? ' · ' + ia.fuentes.length + ' fuente' + (ia.fuentes.length > 1 ? 's' : '') : '') + '</p><div class="mg-chips">' + pista(ia) + '</div>' + avisos(ia);
      };
      dd.querySelector('#mg-r').addEventListener('input', leer);
      K.forEach(([k]) => dd.querySelector('#mg-' + k).addEventListener('input', e => e.target.classList.remove('mg-auto')));
      const pg = dd.querySelector('#mg-pg'); if (pg) pg.onclick = async () => { try { const t = await navigator.clipboard.readText(); if (!t) return U.toast('El portapapeles está vacío'); dd.querySelector('#mg-r').value = t; leer(); } catch (e) { U.toast('No se pudo leer el portapapeles: pégala a mano en la caja'); dd.querySelector('#mg-r').focus(); } };
      dd.querySelector('#mg-cp').onclick = async () => { try { await navigator.clipboard.writeText(prompt); U.toast('Prompt copiado: pégalo en la IA'); } catch (e) { const det = dd.querySelector('.mg-txt'); det.open = true; dd.querySelector('#mg-p').select(); U.toast('Selecciona el texto y cópialo'); } };
      const leerMult = () => { const o = {}; for (const [k, n] of K) { const t = String(U.val('mg-' + k)).trim(); if (!t) continue; const v = parseFloat(t.replace(',', '.')); if (!(v > 0)) return { error: n + ': no es un número válido' }; o[k] = v; }
        if (!Object.keys(o).length) return { error: 'Escribe al menos un múltiplo o pega la respuesta de la IA' };
        if (Object.keys(o).some(k => o[k] > 60)) return { error: 'Hay un múltiplo por encima de 60x: revísalo' }; return { o }; };
      const ctrl = U.autoguardar(dd, { guardar: () => { const l = leerMult(); if (l.error) return { ok: false, msg: 'No se guardaron los múltiplos: ' + l.error }; const r = aplicar(l.o); ctrl.listo(); return r; } });
      dd.querySelector('#mg-ok').onclick = () => { const l = leerMult(); if (l.error) return U.toast(l.error); ctrl.listo(); U.conDeshacer(() => aplicar(l.o)); };
      const aplicar = o => {
        const deIA = ia && K.some(([k]) => o[k] != null && ia.mult[k] && Math.abs(ia.mult[k].mediana - o[k]) < 1e-9);
        return (() => {
          const ff = D().fichas[tk]; if (!ff.mult_hist_manual) ff.mult_hist_previo = { mult: ff.mult_hist ? clone(ff.mult_hist) : null, auto: ff.mult_hist_auto ? clone(ff.mult_hist_auto) : null };   // para «Volver a los automáticos»
          ff.mult_hist = Object.assign({}, g, ff.mult_hist || {}, o);
          ff.mult_hist_manual = Object.assign({ fecha: hoy(), fuente: deIA ? 'medianas de una IA' + (ia.anios.length ? ' (' + ia.anios[0] + '–' + ia.anios[ia.anios.length - 1] + ')' : '') : 'introducidos a mano (medianas con fuente)' }, deIA && ia.fuentes.length ? { fuentes: ia.fuentes.slice(0, 20) } : {});
          let q = 0; if (ff.escenarios) ESC.forEach(x => { const ex = ff.escenarios[x]; if (!ex) return; Object.keys(o).forEach(c => { if (c in ex) { delete ex[c]; q++; } }); if (!Object.keys(ex).length) delete ff.escenarios[x]; });   // si no, un PER fijado a mano en los supuestos taparía el nuevo
          if (ff.escenarios && !Object.keys(ff.escenarios).length) delete ff.escenarios;
          return { ok: true, msg: 'Múltiplos guardados' + (q ? ' y aplicados a los escenarios (' + q + ' celda' + (q > 1 ? 's' : '') + ' a mano sustituida' + (q > 1 ? 's' : '') + ')' : '') };
        })();
      };
    });
  }
  U.multGuia = multGuiaDlg;   // también lo usan los tests
  function informeMult(rep, titulo) {
    const ap = rep.filter(x => x.aplicado), no = rep.filter(x => !x.aplicado);
    U.dlg('<h2>' + esc(titulo) + '</h2>' + (ap.length ? '<div class="tw"><table class="tbl"><thead><tr><th>Ficha</th><th>PER</th><th>P/FCF</th><th>EV/EBITDA</th><th>EV/EBIT</th><th>Años</th><th>Rentab. 5a</th></tr></thead><tbody>' + ap.map(x => '<tr><td>' + esc(x.tk) + '</td>' + ['per', 'pfcf', 'ev_ebitda', 'ev_ebit'].map(k => '<td>' + (isN(x.mult[k]) ? nf(x.mult[k], 1) + 'x' : '<span class="mut">15/9/11x</span>') + '</td>').join('') + '<td>' + nf(Math.max.apply(null, ['per', 'pfcf'].map(k => x.n[k] || 0)), 0) + '</td><td>' + nPc(x.antes) + ' → <b>' + nPc(x.despues) + '</b></td></tr>').join('') + '</tbody></table></div><p class="small mut">Mediana de los múltiplos al cierre de cada ejercicio (hasta 10 años). Lo que no se pudo calcular conserva el genérico. Puedes deshacerlo desde la lista.</p>' : '<p>No se ha podido calcular ninguno.</p>') +
      (no.length ? '<p class="small"><b>Siguen provisionales (' + no.length + '):</b></p><ul class="small">' + no.map(x => '<li>' + esc(x.tk) + ': ' + esc(x.motivo) + '</li>').join('') + '</ul>' : '') + '<div class="acts"><button class="btn" data-a="cerrar">Cerrar</button></div>');
  }
  function calcularMult(solo) {
    if (!HIST) { cargarHist(); return U.toast('Cargando el histórico de precios… vuelve a pulsar'); }
    const rep = L.aplicarMultiplos(D(), HIST, solo); if (rep.some(x => x.aplicado)) Store.save(); U.render(); informeMult(rep, solo ? 'Múltiplos propios · ' + solo[0] : 'Múltiplos propios de ' + rep.filter(x => x.aplicado).length + ' fichas');
  }
  let MACRO = null, macroCarga = false;
  function cargarMacro() { if (MACRO || macroCarga) return; macroCarga = true; fetch('datos/macro.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(j => { MACRO = j || {}; if (j && j.gs10) U.render(); }).catch(() => { MACRO = {}; }); }
  /* Aviso informativo: tipo a 10 años de hoy frente a su mediana en los años que cubre la ficha (no cambia ningún cálculo; el backtest no encontró mejora al usarlo) */
  function avisoTipos(f) {
    const m = MACRO; if (!m || !m.gs10 || !m.gs10_anual || !f || f.divisa !== 'USD' || !f.hist || !f.hist.ventas) return '';
    const n = f.hist.ventas.length, ys = []; for (let i = 0; i < n; i++) { const v = m.gs10_anual[String(f.anio_base - i)]; if (typeof v === 'number') ys.push(v); }
    if (ys.length < 3) return '';
    const s = ys.slice().sort((a, b) => a - b), med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2, dif = m.gs10.valor - med;
    const spr = m.baa10y && typeof m.baa10y.valor === 'number' && typeof m.baa10y.mediana === 'number' ? m.baa10y.valor - m.baa10y.mediana : null;
    return '<p class="small ' + (dif >= 1.5 ? 'c-y' : 'mut') + '" style="margin:6px 0 0"><b>Entorno de tipos</b>: bono de EE. UU. a 10 años ' + nf(m.gs10.valor, 2) + ' % (' + esc(m.gs10.fecha) + ') frente a una mediana de ' + nf(med, 2) + ' % en los años de esta ficha (' + (dif >= 0 ? '+' : '−') + nf(Math.abs(dif), 1) + ' pp).' + (dif >= 1.5 ? ' Entorno exigente: los múltiplos históricos de la ficha se formaron con tipos más bajos, así que conviene no fiarse de la salida a su máximo.' : dif <= -1.5 ? ' Tipos más bajos que los del histórico: los múltiplos de la ficha pueden quedarse cortos.' : ' Sin diferencia relevante.') + (spr != null && spr >= 1 ? ' El diferencial de crédito está ' + nf(spr, 1) + ' pp por encima de su mediana (tensión en crédito).' : '') + ' Solo informativo.</p>';
  }
  function cargarSEC() { if (SECR || secCarga) return; secCarga = true; fetch('datos/resumen.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(j => { SECR = (j && j.empresas) || {}; U.render(); }).catch(() => { SECR = {}; }); }
  /* Para una ficha: ejercicio nuevo publicado y factor de 12 meses (EBIT 12 meses / EBIT del mismo ejercicio en la SEC) */
  function secSEC(tk, f) {
    const e = SECR && ((L.claves(D(), tk).map(c => SECR[c]).find(Boolean))); if (!e || e.error || !f || f.divisa !== 'USD' || V.isFin(f) || V.esFC(f)) return null;   // los bancos tienen otras líneas: no se mezclan con los datos de empresa de la SEC
    const out = { nombre: e.nombre };
    if (L.lineasFaltantes(f).length && !(f.tipo === 'reit')) out.completar = true;
    if (e.ultimo_ejercicio && e.ultimo_ejercicio.anio > f.anio_base) out.nuevo = e.ultimo_ejercicio.anio;
    const an = (e.anual && e.anual.anios) || [], i = an.indexOf(f.anio_base) >= 0 && !(e.ultimo_ejercicio && f.anio_base > e.ultimo_ejercicio.anio) ? an.indexOf(f.anio_base) : an.length - 1;
    const eb = e.anual && e.anual.ebit && e.anual.ebit[i], vb = e.anual && e.anual.ventas && e.anual.ventas[i], t = e.ttm;
    if (t && isN(t.ebit) && isN(eb) && eb > 0 && !out.nuevo && t.fin > (e.ultimo_ejercicio ? e.ultimo_ejercicio.fin : '')) {
      out.doce = { fin: t.fin, k: t.ebit / eb, ventas: t.ventas, ebit: t.ebit, ni: t.ni_reportado, dv: isN(t.ventas) && vb > 0 ? t.ventas / vb - 1 : null, de: t.ebit / eb - 1, anio: an[i], basefin: e.ultimo_ejercicio && e.ultimo_ejercicio.anio === an[i] ? e.ultimo_ejercicio.fin : null, fuente: 'SEC' };
    }
    return out;
  }
  /* Cifras de 12 meses pegadas a mano / desde una IA en la revisión de resultados (empresas sin SEC): se usan igual que las de la SEC mientras la ficha siga en el mismo año base */
  function secManual(tk, f) {
    const R = (Store.get().resultados || []).filter(r => r.tk === tk && r.doce && r.doce.anio_base === f.anio_base && isN(r.doce.dv)).sort((a, b) => (b.doce.fin || '').localeCompare(a.doce.fin || ''))[0];
    return R ? Object.assign({}, R.doce, { k: 1 + R.doce.de, anio: f.anio_base, fuente: R.doce.fuente || 'IA' }) : null;
  }
  function secDe(tk, f) {
    const out = secSEC(tk, f); if (out && (out.doce || out.nuevo)) return out;
    const m = f ? secManual(tk, f) : null; if (!m) return out;
    return Object.assign(out || {}, { doce: Object.assign({ ebit: null }, m) });
  }
  U.sel.valoracion = { get: () => (D().fichas[sel] ? sel : null), set: k => { sel = k; } };
  U.abrirFicha = tk => { sel = tk; U.irA('valoracion'); };
  /* Fichas pendientes de crear (v92): en cuanto el repositorio tiene las cuentas de la empresa en datos/ (SEC o ESEF), se crea su ficha sola
     (en la watchlist), con las notas de origen. Si aún no hay datos, se reintenta en el siguiente arranque. */
  async function crearFichasPendientes() {
    const d = D(), lista = (d.ajustes.crear_fichas || []).slice(); if (!lista.length || typeof DatosWeb === 'undefined') return;
    const hechas = [], siguen = [];
    for (const tk of lista) {
      if (d.fichas[tk]) continue;
      let j = null; try { const r = await fetch('datos/' + tk.replace(/[^A-Z0-9]/g, '_') + '.json', { cache: 'no-cache' }); if (r.ok) j = await r.json(); } catch (e) { j = null; }
      if (!j || j.error || !Array.isArray(j.anios) || j.anios.length < 3) { siguen.push(tk); continue; }
      const f = DatosWeb.aFicha(j, hoy()), c = (d.cribado || {})[tk]; f.estado = 'watchlist'; if (c && c.nombre && !f.nombre) f.nombre = c.nombre;
      f.notas = (f.notas || []).concat([hoy() + ' · Ficha creada sola desde ' + (j.fuente || 'las cuentas oficiales') + ' por estar en el cribado. Revisa los datos y calcula sus múltiplos propios cuando haya histórico de precios.']);
      const mo = (L.MO_V92 || {})[tk], eb = (f.hist.ebit || []).slice(-1)[0];
      if (mo && !(eb > 0)) { f.metodo = 'margen_objetivo'; f.margen_objetivo = Object.assign({}, mo.m); f.mult_comp = { per: 15, pfcf: 15, ev_ebitda: 9, ev_ebit: 11 };
        f.notas.push(hoy() + ' · Pierde dinero: se valora con margen objetivo en el año 5 (' + Math.round(mo.m.conservador * 100) + ' % conservador, ' + Math.round(mo.m.pesimista * 100) + ' % pesimista, ' + Math.round(mo.m.optimista * 100) + ' % optimista; ' + mo.nota + ') y múltiplos genéricos de comparables. Cámbialos si tienes los de sus comparables.'); }
      d.fichas[tk] = f; hechas.push(tk);
    }
    if (siguen.length) d.ajustes.crear_fichas = siguen; else delete d.ajustes.crear_fichas;
    if (hechas.length || siguen.length !== lista.length) { Store.save(); U.render(); }
    if (hechas.length) U.toast('Fichas creadas desde el cribado: ' + hechas.join(', ') + (siguen.length ? ' · pendientes (sin cuentas aún): ' + siguen.join(', ') : ''));
    return { hechas, siguen };
  }
  U.crearFichasPendientes = crearFichasPendientes;
  setTimeout(() => { crearFichasPendientes().catch(e => console.warn(e)); }, 1500);
  U.secDe = secDe; U.cargarSEC = cargarSEC; U.secRaw = () => SECR;

  /* Ejercicio nuevo desde datos/TICKER.json (SEC): se añaden los años que faltan a la ficha (o se sustituye si está muy desfasada) */
  async function nuevoEjercicio(tk) {
    const d = D(), f = d.fichas[tk]; let j;
    if (V.isFin(f)) return U.toast('Los bancos y financieras no se actualizan automáticamente desde la SEC: edita los datos a mano');
    j = await datosSEC(tk);
    if (!j || !j.anios) return U.toast('No encuentro los datos de la SEC de ' + tk);
    const nuevos = j.anios.filter(a => a > f.anio_base), inc = L.lineasFaltantes(f).length > 0;
    if (!nuevos.length && !inc) return U.toast('No hay ejercicios nuevos');
    if (inc || nuevos.length > 1 || f.anio_base < 2020) {
      if (!confirm((inc ? 'La ficha de ' + tk + ' es un borrador incompleto.' : 'La ficha de ' + tk + ' está muy desfasada (' + f.anio_base + ').') + ' ¿Sustituirla por los datos de la SEC (' + j.anios[0] + '–' + j.anios[j.anios.length - 1] + ')? Se conservan los múltiplos históricos y las notas.')) return;
      const g = DatosWeb.aFicha(j, hoy()); ['mult_hist', 'escenarios', 'tipo', 'precio', 'fecha_precio'].forEach(k => { if (f[k] != null && g[k] == null) g[k] = f[k]; });
      g.notas = (f.notas || []).concat(g.notas || [], ['Ficha sustituida por los datos de la SEC el ' + hoy() + ' (antes llegaba a ' + f.anio_base + ').']);
      d.fichas[tk] = g; return U.guardar({ ok: true, msg: 'Ficha de ' + tk + ' actualizada hasta ' + g.anio_base });
    }
    const y = nuevos[0], i = j.anios.indexOf(y), copiadas = [];
    f.anios.push(y);
    Object.keys(f.hist).forEach(k => { const s = f.hist[k]; if (!Array.isArray(s)) return; let v = j.hist[k] && isN(j.hist[k][i]) ? j.hist[k][i] : k === 'extra' ? 0 : null; if (v == null && isN(s[s.length - 1])) { v = s[s.length - 1]; copiadas.push(k); } s.push(v); });
    f.anio_base = y; f.fecha_datos = hoy();
    f.notas = (f.notas || []).concat(['Ejercicio ' + y + ' añadido desde la SEC el ' + hoy() + ' (sin verificar con el informe anual). Revisa en especial intereses (la SEC da el gasto bruto) y caja (efectivo + inversiones a corto); sin dato en la SEC, copiadas del año anterior: ' + (copiadas.join(', ') || 'ninguna') + '.']);
    U.guardar({ ok: true, msg: 'Añadido ' + y + ' a ' + tk + ' desde la SEC' });
  }




  /* El ticker cambió: la lista pública de símbolos de precios (simbolos.json) también tiene que cambiar para que los precios sigan llegando */
  async function simboloRenombrado(viejo, nuevo) {
    try {
      const cfg = await DatosWeb.leerArchivo('simbolos.json'); if (!cfg || !cfg.simbolos) return;
      const S = cfg.simbolos; if (S[nuevo]) return;
      const e = S[viejo]; S[nuevo] = e ? Object.assign({}, e, { y: (e.y || []).map(x => { if (x === viejo) return nuevo; const b = x.split('.')[0], suf = x.slice(b.length); return (suf && b === viejo.split('.')[0] && nuevo.indexOf('.') < 0) ? nuevo + suf : x; }) }) : { y: [nuevo] }; if (!(S[nuevo].y || []).length) S[nuevo].y = [nuevo]; delete S[viejo];
      const r = await DatosWeb.escribirArchivo('simbolos.json', JSON.stringify(cfg, null, 2) + '\n', 'Símbolos: ' + viejo + ' → ' + nuevo);
      if (r.sinToken) return U.toast('Ticker cambiado. Para que lleguen los precios nuevos falta el token de GitHub (botón ↻ Actualizar precios de la cabecera) y repetir el cambio en la lista de símbolos.');
      if (!r.ok) return U.toast('Ticker cambiado, pero no pude actualizar la lista de símbolos: ' + r.msg);
      if (U.simbolos && U.simbolos()) { const m = U.simbolos(); m[nuevo] = S[nuevo]; delete m[viejo]; }
      DatosWeb.lanzarWorkflow('precios.yml', { forzar: 'true' }); U.toast('Ticker cambiado; el precio nuevo llega en 1–2 min (botón ↻ Actualizar precios de la cabecera → Traer lo último)');
    } catch (e) { U.toast('Ticker cambiado, pero no pude actualizar la lista de símbolos'); }
  }

  /* Datos de la SEC de un ticker: prueba el actual, el anterior (si se renombró) y el base sin sufijo */
  async function datosSEC(tk) {
    for (const c of L.claves(D(), tk)) { try { const r = await fetch('datos/' + c.replace(/[^A-Z0-9]/g, '_') + '.json', { cache: 'no-cache' }); if (r.ok) return await r.json(); } catch (e) { /* siguiente */ } }
    return null;
  }

  /* ───── Contrastar una ficha (de informes) con los datos de la SEC: dos fuentes que coinciden = línea verificada («A»); si difieren se enseña y eliges ───── */
  const CRITL = [['ventas', 'Ventas'], ['ebit', 'EBIT'], ['da', 'Amortización'], ['impuestos', 'Impuestos'], ['acciones', 'Acciones (M)'], ['capex', 'Capex'], ['caja', 'Caja'], ['deuda', 'Deuda']];
  async function contrasteSEC(tk) {
    const d = D(), f = d.fichas[tk]; let j;
    j = await datosSEC(tk);
    if (!j || !j.anios || !j.hist) return U.toast('No hay datos de la SEC para ' + tk + ' (solo empresas de EE. UU.; el flujo semanal los genera)');
    const an = (f.anios || []).map(Number), filas = [], off = L.desfaseSEC(f, j), iS = a => j.anios.indexOf(a - off);   // ejercicios que acaban en enero: la ficha los nombra un año después que la SEC
    CRITL.forEach(([k, nom]) => {
      const h = f.hist[k] || [], pares = [];
      an.forEach((a, i) => { const x = h[i], y = (j.hist[k] || [])[iS(a)]; if (isN(x) && isN(y)) pares.push({ a, x, y }); });
      const ult = j.anios.length - 1, yS = (j.hist[k] || [])[ult], u3 = pares.slice(-3);
      const dif = u3.map(p => Math.abs(p.x - p.y) / Math.max(Math.abs(p.x), Math.abs(p.y), 1e-9));
      const fichaUlt = h[an.length - 1], sec = j.hist[k] && j.hist[k][iS(an[an.length - 1])];
      let est, conf = (f.conf || {})[k];
      if (!isN(fichaUlt) && isN(sec)) est = 'falta'; else if (!isN(sec)) est = 'sin'; else if (u3.length >= 2 && dif.every(x => x <= 0.03)) est = 'coincide'; else if (u3.length) est = 'difiere'; else est = 'sin';
      filas.push({ k, nom, est, informe: fichaUlt, sec, conf, an: an[an.length - 1], max: dif.length ? Math.max.apply(null, dif) : null, sube: k === 'caja' && est === 'difiere' && isN(sec) && isN(fichaUlt) && sec > fichaUlt });
    });
    const T = { coincide: ['ok', 'coinciden → verificada'], falta: ['warn', 'falta en tu ficha → usar la SEC'], difiere: ['bad', 'difieren'], sin: ['', 'sin dato en la SEC'] };
    U.dlg('<h2>Contrastar ' + esc(tk) + ' con la SEC</h2><p class="small mut">Compara tu ficha (de los informes) con las cuentas de la SEC de los últimos años. Si coinciden, la línea pasa a «verificada» y sube la fiabilidad. Marca las que quieras sustituir por el dato de la SEC.</p><p class="small mut">Aviso: si los informes de esta empresa también se leyeron del XBRL de la SEC, coincidir confirma que se leyeron bien, pero no es una fuente independiente.</p>' +
      '<div class="tw"><table class="tbl"><thead><tr><th></th><th>Línea</th><th>Ficha ' + an[an.length - 1] + '</th><th>SEC</th><th>Resultado</th></tr></thead><tbody>' +
      filas.map(r => '<tr><td>' + (r.est === 'falta' || r.est === 'difiere' ? '<input type="checkbox" data-sub="' + r.k + '"' + (r.est === 'falta' || r.sube ? ' checked' : '') + '>' : '') + '</td><td>' + esc(r.nom) + '</td><td>' + (isN(r.informe) ? nf(r.informe, 1) : '—') + '</td><td>' + (isN(r.sec) ? nf(r.sec, 1) : '—') + '</td><td class="c-' + ({ coincide: 'g', falta: 'y', difiere: 'r' }[r.est] || '') + '">' + T[r.est][1] + (r.est === 'difiere' && r.max != null ? ' (hasta ' + nf(r.max * 100, 0) + ' %)' : '') + (r.sube ? ' · la SEC incluye inversiones a corto plazo' : '') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<p class="small mut">Ojo con «Caja»: la SEC suma efectivo + inversiones a corto plazo, que es la definición que usa el motor; si difiere mucho de la ficha, suele ser que el informe solo trae el efectivo.</p>' +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="cs-ok">Aplicar</button></div>', dd => {
        dd.querySelector('#cs-ok').onclick = () => {
          const g = clone(f); g.conf = g.conf || {}; const ver = [], sub = [];
          filas.forEach(r => {
            const marcado = dd.querySelector('[data-sub="' + r.k + '"]'), usar = marcado && marcado.checked;
            if (usar) { g.hist[r.k] = an.map((a, i) => { const y = (j.hist[r.k] || [])[iS(a)]; return isN(y) ? y : (g.hist[r.k] || [])[i] != null ? g.hist[r.k][i] : null; }); g.conf[r.k] = 'A'; sub.push(r.nom); }   // dato del 10-K: fuente primaria (antes «P» y contrastar de nuevo bajaba la fiabilidad)
            else if (r.est === 'coincide') { g.conf[r.k] = 'A'; ver.push(r.nom); }
          });
          g.notas = (g.notas || []).concat(['Contraste con la SEC el ' + hoy() + ': verificadas por coincidir con la SEC: ' + (ver.join(', ') || 'ninguna') + '. Sustituidas por el dato de la SEC: ' + (sub.join(', ') || 'ninguna') + '.']);
          if (!L.lineasFaltantes(g).length) delete g._borrador;
          D().fichas[tk] = g; U.guardar({ ok: true, msg: 'Contraste aplicado: ' + ver.length + ' líneas verificadas' }); };
      });
  }

  /* ───── Completar con una IA las líneas que faltan de una ficha borrador (intereses, impuestos, amortización, capex, deuda, caja) ─────
     Dos modos para que valga con cualquier IA: «navegar» (la IA abre las páginas) y «pegar» (tú copias el texto de las páginas y se lo pegas: no necesita navegación). */
  const LINEAS_IA = ['intereses', 'impuestos', 'da', 'capex', 'deuda', 'caja'];
  const BOLSA_SA = { MC: 'bme', PA: 'epa', DE: 'etr', F: 'fra', AS: 'ams', L: 'lon', MI: 'bit', BR: 'ebr', LS: 'eli', HK: 'hkg', SW: 'swx', ST: 'sto', CO: 'cph', HE: 'hel', OL: 'osl', T: 'tyo', TO: 'tsx', AX: 'asx', AT: 'ath', VI: 'vie', IR: 'ise' };
  const simboloYahoo = tk => { const S = U.simbolos && U.simbolos(), e = S && S[tk]; return (e && e.y && e.y[0]) || ((D().precios || {})[tk] || {}).simbolo || tk; };
  /* Enlaces a las páginas de datos para un símbolo de Yahoo (ej. VID.MC, AAPL) */
  function enlacesDatos(sym, trim, opc) {
    sym = String(sym || '').trim(); const m = /^(.+)\.([A-Z]{1,2})$/.exec(sym), base = m ? m[1] : sym, ex = m ? BOLSA_SA[m[2]] : null, q = trim ? '?p=quarterly' : '', y = trim ? '?frequency=quarterly' : '';
    const sa = ex ? 'https://stockanalysis.com/quote/' + ex + '/' + base.toLowerCase() + '/' : 'https://stockanalysis.com/stocks/' + base.toLowerCase() + '/', ya = 'https://finance.yahoo.com/quote/' + encodeURIComponent(sym) + '/';
    const L1 = [['StockAnalysis · cuenta de resultados', sa + 'financials/income-statement/' + q], ['StockAnalysis · balance', sa + 'financials/balance-sheet/' + q]];
    if (!trim) L1.push(['StockAnalysis · flujos de caja', sa + 'financials/cash-flow-statement/' + q]);
    if (opc) L1.push(['Yahoo · resultados (opcional)', ya + 'financials/' + y], ['Yahoo · balance (opcional)', ya + 'balance-sheet/' + y]), !trim && L1.push(['Yahoo · flujos de caja (opcional)', ya + 'cash-flow/' + y]);
    return L1.map(([n, u]) => ({ n, u }));
  }
  U.enlacesDatos = enlacesDatos; U.simboloYahoo = simboloYahoo;
  const REGLAS_IA = 'REGLAS: usa SOLO datos de las páginas indicadas (no tu memoria, no estimes, no inventes). Si un dato no aparece pon null. Importes en millones de la divisa de la ficha, en número (sin texto ni símbolos), con punto decimal. Responde SOLO con el JSON, sin texto antes ni después.';
  function promptLineas(tk, modo, sym) {
    const f = D().fichas[tk], h = f.hist, an = f.anios || [], r1 = x => (isN(x) ? Math.round(x * 10) / 10 : null), fila = k => JSON.stringify((h[k] || []).map(r1)), div = f.divisa || 'EUR', E = enlacesDatos(sym || simboloYahoo(tk));
    const campos = 'LÍNEAS QUE NECESITO (un valor por cada año [' + an.join(', ') + '], en ese orden, de MÁS ANTIGUO a MÁS RECIENTE, números positivos). Dónde está cada una en StockAnalysis:\n- intereses = Interest Expense (cuenta de resultados) MENOS Interest & Investment Income, como coste neto (si los ingresos superan al gasto, número negativo).\n- impuestos = Income Tax Expense (cuenta de resultados).\n- da = Depreciation & Amortization (flujos de caja).\n- capex = Capital Expenditures + Sale (Purchase) of Intangibles (flujos de caja), en positivo; sin compras de empresas.\n- deuda = Short-Term Debt + Current Portion of Long-Term Debt + Long-Term Debt (balance), SIN las filas de Leases / arrendamientos.\n- caja = Cash & Short-Term Investments (balance).\n- leases_deuda = filas de Leases del balance (corriente + largo plazo). minoritarios = Minority Interest in Earnings (cuenta de resultados; 0 si no hay).\n';
    const formato = 'FORMATO (rellena las listas, una posición por año; "contraste" = lo que da CADA fuente por separado, para las líneas donde tengas dos fuentes):\n{"anios":[' + an.join(',') + '],"intereses":[],"impuestos":[],"da":[],"capex":[],"deuda":[],"caja":[],"leases_deuda":[],"minoritarios":[],"resumen":"qué filas has usado y cualquier duda","faltan":["líneas que no has podido sacar del texto, y por qué"],"fiabilidad":"alta|media|baja"}\nSi además tienes una segunda fuente (Yahoo) y difiere más de un 5 %, pon el dato de StockAnalysis y explícalo en "resumen".';
    const cab = 'Eres un analista financiero. Tarea: extraer cuentas anuales de ' + (f.nombre || tk) + ' (símbolo ' + (sym || simboloYahoo(tk)) + ', divisa ' + div + ') para completar mi ficha. Años: ' + an.join(', ') + '. Ya tengo (millones de ' + div + '): ventas ' + fila('ventas') + ' · EBIT ' + fila('ebit') + ' · beneficio neto ' + fila('ni_reportado') + ' — úsalos para comprobar que miras la empresa y las unidades correctas.\n\n';
    if (modo === 'pegar') return cab + 'Debajo te pego el TEXTO COPIADO de 3 páginas de StockAnalysis (cuenta de resultados, balance y flujos de caja); puede traer menús y publicidad, ignóralos. No necesitas navegar ni buscar nada.\nOJO: en StockAnalysis las columnas van del año MÁS RECIENTE al más antiguo y hay una columna «TTM» que debes IGNORAR; el año es el del cierre del ejercicio (FY 2025 = 2025). Devuélvelo en el orden de mi lista (de más antiguo a más reciente). Si un año no aparece (StockAnalysis da unos 5), pon null.\nSi falta una de las 3 páginas entera (p. ej. no hay balance), no inventes: responde SOLO {"error":"faltan_paginas","faltan":["balance"]}. Si solo faltan algunos años o filas, rellena lo que puedas y apunta el resto en "faltan".\n\n' + campos + '\n' + formato + '\n\n' + REGLAS_IA + '\n\n=== TEXTO COPIADO DE LAS PÁGINAS (pégalo aquí debajo) ===\n';
    return cab + 'PASO 1. Abre estas páginas:\n' + E.map(x => '- ' + x.n + ': ' + x.u).join('\n') + '\nSi no puedes abrir páginas web, responde SOLO {"error":"sin_navegacion"} y nada más (no respondas de memoria).\nSi alguna no carga, usa las demás o la web de relación con inversores de la empresa.\n\nPASO 2. Copia los datos de cada año y compara las dos fuentes.\n\n' + campos + '\n' + formato + '\n\n' + REGLAS_IA;
  }
  const norm = k => String(k).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z&]/g, '');
  const ALIAS = { intereses: ['intereses', 'gastosfinancieros', 'interest', 'interesesnetos', 'resultadofinanciero'], impuestos: ['impuestos', 'impuesto', 'tax', 'taxes', 'taxprovision', 'incometax'], da: ['da', 'd&a', 'amortizacion', 'amortizaciones', 'depreciacion', 'depreciation'], capex: ['capex', 'inversiones', 'capitalexpenditure'], deuda: ['deuda', 'deudabruta', 'debt', 'deudafinanciera'], caja: ['caja', 'efectivo', 'cash'], leases_deuda: ['leasesdeuda', 'leases', 'arrendamientos', 'deudaleases'], minoritarios: ['minoritarios', 'minorities'] };
  function normalizarRespuesta(j) {   // tolera nombres de campo en otro formato, mayúsculas, tildes
    const o = {}; Object.keys(j).forEach(k => { const n = norm(k); const c = Object.keys(ALIAS).find(c => ALIAS[c].includes(n)); o[c || k] = j[k]; }); return o;
  }
  function aplicarLineas(tk, txt) {
    const f = D().fichas[tk], an = (f.anios || []).map(Number), n = an.length, j0 = L.jsonDeIA(txt, o => !Array.isArray(o) && ['datos', 'anios', 'contraste', 'error', 'lineas'].some(k => k in o)); if (!j0 || Array.isArray(j0)) throw new Error('No encuentro un JSON válido en lo que has pegado' + (/[{[]/.test(String(txt || '')) ? ' (puede que la IA lo haya cortado: pídele que lo repita completo)' : '') + '.');
    if (j0.error === 'sin_navegacion' || /sin_navegacion/.test(String(j0.error || ''))) throw new Error('Esa IA no puede abrir páginas web. Cambia a «Mi IA no puede abrir páginas»: abre los enlaces, copia el texto de las páginas y pégaselo a la IA debajo del texto.');
    if (/faltan/.test(String(j0.error || ''))) throw new Error('A la IA le faltan páginas: ' + (Array.isArray(j0.faltan) ? j0.faltan.join(', ') : String(j0.faltan || j0.error)) + '. Copia también esas páginas (cuenta de resultados, balance y flujos de caja de StockAnalysis), pégalas a continuación del mensaje y pídele que repita.');
    const j = normalizarRespuesta(j0);
    const num = x => (isN(x) ? x : typeof x === 'string' && x.trim() !== '' && isFinite(Number(x.replace(/\s/g, '').replace(',', '.'))) ? Number(x.replace(/\s/g, '').replace(',', '.')) : null), nuevo = {}, av = [];
    if (Array.isArray(j.anios) && j.anios.length && (j.anios.length !== n || j.anios.some((a, i) => Number(a) !== an[i]))) throw new Error('Los años no coinciden con los de la ficha (' + an.join(', ') + '). Pídele a la IA que use exactamente esos años y en ese orden.');
    const ABS = new Set(['impuestos', 'da', 'capex', 'deuda', 'caja', 'leases_deuda']);   // las fuentes dan capex y otras líneas en negativo: se usa el valor absoluto
    LINEAS_IA.concat(['leases_deuda', 'minoritarios']).forEach(k => { const a = j[k]; if (a == null) return; if (!Array.isArray(a) || a.length !== n) throw new Error('«' + k + '» debe tener ' + n + ' valores (uno por año: ' + an.join(', ') + '), pone ' + (Array.isArray(a) ? a.length : 'otra cosa') + '.'); nuevo[k] = a.map(num).map(x => (x != null && ABS.has(k) ? Math.abs(x) : x)); });
    if (!Object.keys(nuevo).some(k => nuevo[k].some(isN))) throw new Error('La IA no ha encontrado ninguna cifra' + (j.resumen ? ' (dice: «' + String(j.resumen).slice(0, 160) + '»)' : '') + '. Si esa IA no navega, usa «Mi IA no puede abrir páginas» y pega tú el texto de las páginas.');
    const ult = k => nuevo[k] && isN(nuevo[k][n - 1]);
    const faltan = ['impuestos', 'da', 'capex', 'deuda', 'caja'].filter(k => !(f.hist[k] && isN((f.hist[k] || [])[n - 1])) && !ult(k));
    if (faltan.length) throw new Error('Falta el dato del último año (' + an[n - 1] + ') de: ' + faltan.join(', ') + '. Sin eso no se puede valorar; prueba con otra fuente o ponlo a mano.');
    if (!nuevo.intereses && !(f.hist.intereses && f.hist.intereses.some(isN))) { nuevo.intereses = Array(n).fill(null); av.push('Sin intereses: se toman como 0 (si la empresa tiene deuda importante, ponlos a mano).'); }
    const ct0 = j.contraste && typeof j.contraste === 'object' ? j.contraste : {}, ctn = {}; Object.keys(ct0).forEach(k => { ctn[norm(k) === 'da' ? 'da' : (Object.keys(ALIAS).find(c => ALIAS[c].includes(norm(k))) || k)] = ct0[k]; });
    const fuentesDe = c => (Array.isArray(c) ? c : c && typeof c === 'object' ? Object.keys(c).map(fu => ({ fuente: fu, valores: c[fu] })) : []).filter(x => x && Array.isArray(x.valores)).map(x => ({ fuente: x.fuente, valores: x.valores.map(num).map(v => (v != null ? Math.abs(v) : v)) }));
    const disc = [], una = [], NOM = { intereses: 'intereses', impuestos: 'impuestos', da: 'amortización', capex: 'capex', deuda: 'deuda', caja: 'caja', leases_deuda: 'arrendamientos', minoritarios: 'minoritarios' };
    Object.keys(nuevo).forEach(k => { const F = fuentesDe(ctn[k]); if (!nuevo[k].some(isN)) return; if (F.length < 2) { if (k !== 'minoritarios') una.push(NOM[k]); return; } const r = L.contrastar(F, nuevo[k]); r.discrepancias.forEach(x => disc.push(NOM[k] + ' ' + an[x.i] + ': ' + x.min.f + ' ' + x.min.v + ' vs ' + x.max.f + ' ' + x.max.v + ' (' + Math.round(x.dif * 100) + ' %)')); });
    if (una.length) av.push('Sin contraste entre varias fuentes: ' + una.join(', ') + '.');
    if (disc.length) av.push(disc.length + ' diferencias de más del 5 % entre fuentes: ' + disc.slice(0, 6).join('; ') + (disc.length > 6 ? '…' : ''));
    const v0 = f.hist.ventas[n - 1];
    if (isN(v0) && v0 > 0) ['capex', 'da'].forEach(k => { const x = nuevo[k] && nuevo[k][n - 1]; if (isN(x) && x / v0 > 0.4) av.push('«' + k + '» del último año es ' + Math.round(x / v0 * 100) + ' % de las ventas: comprueba unidades y signo.'); });
    Object.keys(nuevo).forEach(k => { f.hist[k] = nuevo[k]; });
    ['minoritarios', 'otros', 'leases', 'leases_deuda'].forEach(k => { if (!Array.isArray(f.hist[k])) f.hist[k] = Array(n).fill(0); });
    ['equity', 'goodwill'].forEach(k => { if (!Array.isArray(f.hist[k])) f.hist[k] = Array(n).fill(null); });
    f.notas = (f.notas || []).concat(['Líneas completadas por IA desde webs de datos el ' + hoy() + ' (sin verificar con el informe anual): ' + Object.keys(nuevo).join(', ') + '.' + (j.resumen ? ' ' + String(j.resumen) : '') + (Array.isArray(j.fuentes) && j.fuentes.length ? ' Fuentes: ' + j.fuentes.map(String).join(' · ') + '.' : '')]);
    if (av.length) f.notas.push('Avisos al completar con IA: ' + av.join(' '));
    f.fecha_datos = hoy(); return { av, disc, una, fiab: String(j.fiabilidad || '') };
  }
  /* Informe tras importar lo que ha encontrado la IA que busca por su cuenta: qué entra, qué se deja para revisar y qué queda pendiente (con el texto de la fase 2) */
  function informeBusqueda(tk, o, sym) {
    const f = D().fichas[tk], nom = { da: 'amortización', capex: 'capex', fco: 'flujo de caja operativo', deuda: 'deuda', caja: 'caja', leases_deuda: 'arrendamientos', acciones: 'acciones', intereses: 'intereses', impuestos: 'impuestos' };
    const por = (arr, g) => { const m = {}; arr.forEach(x => { (m[g(x)] = m[g(x)] || []).push(x); }); return m; };
    const pend = por(o.pendiente, x => x.linea), esc1 = por(o.escritos, x => x.linea);
    const filas = Object.keys(esc1).map(k => '<li><b>' + esc(nom[k] || k) + '</b>: ' + esc1[k].map(x => x.anio).join(', ') + '</li>').join('');
    const pendTxt = Object.keys(pend).map(k => '<li><b>' + esc(nom[k] || k) + '</b>: ' + pend[k].map(x => x.anio).join(', ') + '</li>').join('');
    U.dlg('<h2>' + esc(tk) + ': datos importados</h2>' +
      (o.escritos.length ? '<p class="small">Se han escrito <b>' + o.escritos.length + '</b> cifras con su enlace de origen (quedan en las fuentes de la ficha).</p><ul class="small">' + filas + '</ul>' : '<div class="alert warn">No se ha escrito ninguna cifra nueva (ya estaban o la IA no trajo enlaces).</div>') +
      (o.cambiosGrandes.length ? '<div class="alert warn"><b>Cambios de más del 25 %</b> sobre lo que había (revisa que la definición sea la buena): ' + esc(o.cambiosGrandes.slice(0, 8).join(' · ')) + (o.cambiosGrandes.length > 8 ? '…' : '') + '</div>' : '') +
      (o.revisar.length ? '<div class="alert bad"><b>No aplicado (diferencia de más de 5 veces)</b>: ' + esc(o.revisar.slice(0, 6).map(x => x.linea + ' ' + x.anio + ': ficha ' + x.actual + ' / IA ' + x.ia).join(' · ')) + '. Suele ser otra definición o unidades: míralo a mano.</div>' : '') +
      (o.sinFuente.length ? '<div class="alert warn">Descartadas por no traer enlace: ' + esc(o.sinFuente.slice(0, 10).join(', ')) + (o.sinFuente.length > 10 ? '…' : '') + '.</div>' : '') +
      o.av.map(x => '<div class="alert warn">' + esc(x) + '</div>').join('') +
      (o.pendiente.length ? '<p class="small"><b>Pendiente</b> (' + o.pendiente.length + ' datos):</p><ul class="small">' + pendTxt + '</ul><p class="small mut">Copia el texto de la fase 2 en una IA nueva y pega su respuesta con «Completar con una IA» → «puede buscar en internet». Ya lleva dentro lo conseguido y los documentos encontrados.</p><textarea id="ib-p" rows="5" readonly></textarea><div class="acts"><button class="btn sec" id="ib-copy">Copiar texto de la fase 2</button></div>' : '<div class="alert ok">Nada pendiente de estas líneas.</div>') +
      '<div class="acts"><button class="btn sec" id="ib-undo">Deshacer esta carga</button><button class="btn" data-a="cerrar">Entendido</button></div>', dd => {
      const ta = dd.querySelector('#ib-p'); if (ta) { ta.value = L.promptFase2(D(), tk, sym); dd.querySelector('#ib-copy').onclick = () => { ta.select(); try { navigator.clipboard.writeText(ta.value); } catch (e) { document.execCommand && document.execCommand('copy'); } U.toast('Texto de la fase 2 copiado'); }; }
      dd.querySelector('#ib-undo').onclick = () => { if (L.deshacerBusqueda(D(), tk)) { U.guardar({ ok: true, msg: 'Carga deshecha' }); U.dlg('<h2>Carga deshecha</h2><p class="small">La ficha ha vuelto a como estaba antes de importar.</p><div class="acts"><button class="btn" data-a="cerrar">Entendido</button></div>'); } };
    });
  }
  function lineasIA(tk) {
    const f = D().fichas[tk]; if (!f) return; U.cargarSimb && U.cargarSimb(); const sym0 = simboloYahoo(tk);
    U.dlg('<h2>Completar ' + esc(tk) + ' con una IA</h2><p class="small mut">Vale con cualquier IA (Claude, ChatGPT, Gemini…). Elige según lo que pueda hacer la tuya:</p>' +
      '<div class="f2">' + U.campo('li-sym', 'Símbolo en Yahoo (ej. VID.MC)', sym0) + '<div><label for="li-modo">Mi IA…</label><select id="li-modo"><option value="busca">puede buscar en internet (la IA busca sola)</option><option value="pegar">no puede abrir páginas (pego yo el texto)</option><option value="nav">puede abrir las páginas que le doy</option></select></div></div>' +
      '<div id="li-ayuda" class="small" style="margin:6px 0"></div><textarea id="li-p" rows="7" readonly></textarea><div class="acts"><button class="btn sec" id="li-copy">Copiar texto</button></div>' +
      '<label for="li-r">Respuesta de la IA (el JSON)</label><textarea id="li-r" rows="6" placeholder="Pega aquí el JSON"></textarea><div id="li-err" class="alert bad" style="display:none"></div>' +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="li-ok">Usar estas cifras</button></div>', dd => {
      const pintar = () => { const modo = dd.querySelector('#li-modo').value, sym = dd.querySelector('#li-sym').value.trim() || sym0; dd.querySelector('#li-p').value = modo === 'busca' ? L.promptBusqueda(D(), tk, sym) : promptLineas(tk, modo, sym);
        dd.querySelector('#li-ayuda').innerHTML = modo === 'busca' ? '<b>Cómo hacerlo:</b> copia el texto de abajo y pégalo en una IA que pueda buscar en internet (Claude, ChatGPT, Gemini…); no tienes que abrir ninguna página. Pega aquí su respuesta (vale con la respuesta entera: la app lee el bloque JSON). Cada cifra debe traer su fuente (enlace, o documento con página como URD2025.pdf#p79): sin fuente no se importa. Si queda algo pendiente, la app te prepara el texto de la fase 2.' : modo === 'pegar' ? '<b>Cómo hacerlo (sin internet en la IA):</b> 1) copia el texto de abajo y pégalo en tu IA; 2) abre los 3 enlaces, en cada uno pulsa Ctrl+A y Ctrl+C y pega el texto a continuación, uno tras otro (cuenta de resultados, balance y flujos de caja); 3) pega aquí su respuesta. Con eso basta: no hace falta Yahoo. <b>El prompt solo no sirve: sin las 3 páginas pegadas la IA contestará «faltan_paginas».</b><br>' + enlacesDatos(sym).map(x => '<a href="' + esc(x.u) + '" target="_blank" rel="noopener">' + esc(x.n) + '</a>').join(' · ') : '<b>Cómo hacerlo:</b> copia el texto de abajo, pégalo en tu IA (con navegación activada) y pega aquí su respuesta. Si dice que no puede abrir páginas, cambia a la otra opción.'; };
      dd.querySelector('#li-modo').onchange = pintar; dd.querySelector('#li-sym').oninput = pintar; pintar();
      dd.querySelector('#li-copy').onclick = () => { const t = dd.querySelector('#li-p'); t.select(); try { navigator.clipboard.writeText(t.value); } catch (e) { document.execCommand && document.execCommand('copy'); } U.toast('Texto copiado'); };
      dd.querySelector('#li-ok').onclick = () => { if (dd.querySelector('#li-modo').value === 'busca') { try { const sym = dd.querySelector('#li-sym').value.trim() || sym0, o = L.aplicarBusqueda(D(), tk, dd.querySelector('#li-r').value); U.guardar({ ok: true, msg: 'Datos importados: ' + o.escritos.length + ' cifras' }); informeBusqueda(tk, o, sym); } catch (e) { const b = dd.querySelector('#li-err'); b.style.display = ''; b.textContent = e.message; } return; }
      try { const o = aplicarLineas(tk, dd.querySelector('#li-r').value); U.guardar({ ok: true, msg: 'Ficha completada' }); if (o.av.length) U.dlg('<h2>Ficha completada: revisa esto</h2>' + o.av.map(x => '<div class="alert warn">' + esc(x) + '</div>').join('') + '<p class="small mut">Los avisos también quedan en las notas de la ficha. Contrasta con el informe anual los datos con diferencias antes de fiarte de la valoración.</p><div class="acts"><button class="btn" data-a="cerrar">Entendido</button></div>'); } catch (e) { const b = dd.querySelector('#li-err'); b.style.display = ''; b.textContent = e.message; } };
    });
  }
  U._lineasIA = { promptLineas, aplicarLineas, enlacesDatos };

  /* ───── Lista ───── */
  /* Bloques plegables de la lista (calidad, grupos): se recuerda si los dejaste abiertos o cerrados */
  const PLEG_K = 'mi-cartera:val-plegado', PLEG_DEF = { calidad: 0, cartera: 1, pasan: 1, excartera: 1, otras: 0, candidata: 1 };
  let pleg = (() => { try { return Object.assign({}, PLEG_DEF, JSON.parse(localStorage.getItem(PLEG_K) || '{}')); } catch (e) { return Object.assign({}, PLEG_DEF); } })();
  const bloque = (id, titulo, extra, cuerpo) => '<details class="vgrp" data-vg="' + id + '"' + (pleg[id] ? ' open' : '') + '><summary><span class="vg-t">' + titulo + '</span> ' + (extra || '') + '</summary>' + cuerpo + '</details>';
  document.addEventListener('toggle', e => { const g = e.target && e.target.dataset && e.target.dataset.vg; if (!g) return; pleg[g] = e.target.open ? 1 : 0; try { localStorage.setItem(PLEG_K, JSON.stringify(pleg)); } catch (er) { } }, true);
  function vistaLista() {
    const d = D(), a = d.ajustes, q = L.norm(filtro), ks = Object.keys(d.fichas).filter(k => !q || L.norm(k + ' ' + (d.fichas[k].nombre || '')).includes(q));
    cargarSEC();
    const filas = ks.map(k => ({ k, est: estadoDe(k), v: L.valoracion(d, k, hoy()) })).filter(x => x.v);
    /* Watchlist: solo las que pasan el cribado y las que estuvieron en cartera (dos grupos); el resto, plegado aparte */
    const pasa = k => !!(U.cribadoPasa && U.cribadoPasa(k)), exC = k => L.estuvoEnCartera(d, k);
    const grupoDe = x => x.est === 'cartera' ? 'cartera' : x.est === 'candidata' ? 'candidata' : pasa(x.k) ? 'pasan' : exC(x.k) ? 'excartera' : 'otras';
    const pend = Object.keys(d.cribado || {}).filter(k => !d.fichas[k] && pasa(k) && (!q || L.norm(k + ' ' + (d.cribado[k].nombre || '')).includes(q))).sort();
    const grupos = [['cartera', 'En cartera', ''], ['pasan', 'Watchlist · pasan el cribado', 'Empresas fuera de tu cartera que pasan el cribado (también las que pasaste tú a mano).'], ['excartera', 'Watchlist · estuvieron en cartera', 'Las vendiste: sigue su valoración por si vuelven a estar baratas.'],
      ['candidata', 'Candidatas', ''], ['otras', 'Otras fichas', 'Fuera de cartera, sin pasar el cribado y sin haber estado en cartera: no salen en la watchlist.']];
    let h = (U.avisoPrecios ? U.avisoPrecios() : '') + '<div class="tools"><button class="btn" data-v="nueva">+ Nueva ficha</button><button class="btn sec" data-v="releer" title="Vuelve a leer el índice de informes y rehace las fichas borrador">↻ Releer informes</button><input id="v-q" type="search" placeholder="Buscar" value="' + esc(filtro) + '"></div>';
    const cal = panelCalidad(d) + calidadHtml(d), nc = x => CAL.filter(c => c.nivel === x).length;
    if (cal) h += bloque('calidad', 'Calidad de las fichas', '<span class="small"><span class="pill bad">' + nc('r') + ' poco fiables</span> <span class="pill warn">' + nc('y') + ' a revisar</span></span>', cal);
    const fila = ({ k, v }) => {
      const extra = (grupoDe({ k, est: estadoDe(k) }) === 'pasan' && exC(k) ? ' <span class="pill">estuvo en cartera</span>' : '');
      if (v.noSoportado || v.error) return '<div class="row click" data-v="abrir" data-k="' + esc(k) + '"><div class="main"><div class="name">' + esc(v.nombre) + extra + '</div><div class="meta">' + esc(k) + (v.incompleta ? ' · <span class="pill warn">ficha incompleta</span> faltan ' + esc(v.incompleta.join(', ')) : v.error ? ' · error: ' + esc(v.error) : ' · tipo sin método') + '</div></div></div>';
      return '<div class="row click" data-v="abrir" data-k="' + esc(k) + '"><div class="main"><div class="name">' + esc(v.nombre) + extra + calPill(k) + (v.graves ? ' <span class="pill warn">datos dudosos</span>' : '') + ((secDe(k, d.fichas[k]) || {}).nuevo ? ' <span class="pill">ejercicio ' + secDe(k, d.fichas[k]).nuevo + ' publicado</span>' : '') + '</div>' +
        '<div class="meta">' + esc(k) + ' · ' + esc(U.money(v.precio, v.divisa)) + (v.entrada ? ' · entrada ' + nf(v.entrada, 2) : '') + '</div></div>' +
        '<div class="num"><span class="pill ' + (v.revisar ? 'warn' : tono(v.ref, a)) + '"' + (v.revisar ? ' title="Revisar: la compra depende de recuperar un múltiplo alto"' : '') + '>' + (v.ref == null ? '—' : pc(v.ref)) + (v.revisar ? ' · revisar' : '') + '</span><div class="meta">anual · 5 años' + (v.refUsuario != null ? '<br>tu PER ' + nf(v.perUsuario, 0) + ': <b>' + pc(v.refUsuario) + '</b>' : '') + '</div></div></div>';
    };
    grupos.forEach(([g, t, ayuda]) => {
      const rows = filas.filter(x => grupoDe(x) === g).sort((x, y) => (y.v.ref == null ? -9 : y.v.ref) - (x.v.ref == null ? -9 : x.v.ref));
      const pp = g === 'pasan' ? pend : [];
      if (!rows.length && !pp.length) return;
      h += bloque(g, t, '<span class="mut small">' + (rows.length + pp.length) + (pp.length ? ' · ' + pp.length + ' pendiente' + (pp.length > 1 ? 's' : '') : '') + '</span>',
        (ayuda ? '<p class="small mut vg-ayuda">' + ayuda + '</p>' : '') + '<div class="card">' + rows.map(fila).join('') +
        pp.map(k => '<div class="row"><div class="main"><div class="name">' + esc(d.cribado[k].nombre || k) + ' <span class="pill warn">pendiente</span></div><div class="meta">' + esc(k) + ' · pasa el cribado pero aún no tiene ficha de valoración</div></div><div class="num">' + (U.encargoHtml ? U.encargoHtml(k, true) + ' ' : '') + '<button class="btn sec sm" data-v="nuevade" data-k="' + esc(k) + '">Crear a mano</button></div></div>').join('') + '</div>');
    });
    if (!filas.length && !pend.length) h += '<div class="card empty">' + (ks.length ? 'Sin resultados.' : 'Aún no hay fichas. Importa tus datos o crea una nueva.') + '</div>';
    return h;
  }

  /* ───── Detalle ───── */
  const sec = (id, t, cnt, body) => '<details class="card sec2" data-v-sec="' + id + '"' + (abiertos[id] ? ' open' : '') + '><summary><b>' + t + '</b> <span class="mut small">' + (cnt || '') + '</span></summary>' + body + '</details>';
  const esManual = (f, s, k) => !!(f && f.escenarios && f.escenarios[s] && isN(f.escenarios[s][k]));
  /* «Tu PER»: un campo; si tiene valor, segunda lectura con ese PER de salida (resto de múltiplos en proporción) junto a la del sistema */
  function tuPerHtml(f, sc0, cons) {
    const fd = D().fichas[sel], A = D().ajustes; if (!fd || V.esMO(f)) return '';
    const vu = L.valoracionUsuario(D(), sel, f, sc0), sist = isN(sc0.per) && sc0.per > 0 ? sc0.per : sc0.pfcf, fpS = x => (isN(x) ? String(+x.toFixed(1)).replace('.', ',') : '—');
    const inp = '<label class="tuper"><span>Tu PER</span><input type="number" inputmode="decimal" step="0.5" min="1" max="100" data-v-peru value="' + (fd.per_usuario && fd.per_usuario.per > 0 ? fd.per_usuario.per : '') + '" placeholder="' + (isN(sist) ? +sist.toFixed(1) : '') + '" aria-label="Tu PER de salida"></label>';
    if (!vu) return '<div class="tuper-b small">' + inp + '<span class="mut">El sistema sale a PER ' + fpS(sist) + '. Si tras investigar (competidores, perspectivas) crees que es otro, escríbelo y verás también tu valoración.</span></div>';
    const fp = x => (isN(x) ? String(+x.toFixed(1)).replace('.', ',') : '—'), tn = v => (v == null ? '' : v >= A.objetivo / 100 ? 'ok' : v >= A.minimo / 100 ? 'warn' : 'bad');
    return '<div class="tuper-b small">' + inp + '<span><b>Con tu PER ' + fp(vu.per) + '</b> (sistema ' + fp(sist) + '): <span class="pill ' + tn(vu.ref) + '">' + pc(vu.ref) + ' anual</span> frente a ' + pc(cons.cagr[5].ref) + '. Objetivo a 5 años ' + (vu.objetivo > 0 ? nf(vu.objetivo, 2) : '—') + '; entrada para tu ' + nf(A.objetivo, 0) + ' %: ' + (vu.entrada ? nf(vu.entrada, 2) : '—') + '; máximo para tu ' + nf(A.minimo, 0) + ' %: ' + (vu.max ? nf(vu.max, 2) : '—') + '. Mismo crecimiento y margen; P/FCF y EV/EBITDA en la misma proporción. Vacía el campo para quitarla.</span></div>';
  }
  function numIn(attrs, v, step) { return '<input type="number" step="' + (step || 'any') + '" inputmode="decimal" ' + attrs + ' value="' + (isN(v) ? +(+v).toFixed(3) : '') + '">'; }
  function vistaDetalle() {
    const d = D(), a = d.ajustes, f0 = d.fichas[sel]; if (!f0) { sel = null; return vistaLista(); }
    const f = fichaCon(sel), fin = V.isFin(f), mo = V.esMO(f), fc = V.esFC(f), o = a.objetivo, m = a.minimo, pAviso = L.precioFicha(d, sel).aviso, pConv = L.precioFicha(d, sel).convertido;
    let h = '';
    if (!V.soportado(f)) return h + '<div class="alert warn" style="margin-top:10px">Este tipo de empresa (REIT) no está soportado por el método de valoración.</div>' + acciones(f);
    if (!isN(f.precio)) return h + '<h2 style="margin:12px 0 4px">' + esc(sel) + ' — ' + esc(f.nombre || '') + '</h2><div class="alert warn" style="margin-top:10px">La ficha no tiene precio. Ponlo y revisa los datos para ver la valoración.</div><div class="tools"><button class="btn" data-v="precio">Poner precio</button></div>' + acciones(f);
    const calH = fichaCalidad(sel);
    let R, fi, act; const sc = {};
    try { if (f._borrador && !fin && f.tipo !== 'reit' && L.lineasFaltantes(f).some(x => x !== 'intereses')) throw new Error('ficha incompleta');   // un borrador sin deuda/caja/… no se valora: saldría inflado
      ESC.forEach(s => { sc[s] = escDe(f, s); R = R || {}; R[s] = V.proyectar(f, sc[s]); }); fi = V.fiabilidad(f, hoy()); act = V.actuales(f); }
    catch (e) {
      if (!(e && e.message === 'ficha incompleta')) console.warn('Valoración ' + sel + ':', e && e.stack || e);
      const falta = L.lineasFaltantes(f); cargarSEC(); const sd0 = secDe(sel, f);
      return h + '<h2 style="margin:12px 0 4px">' + esc(sel) + ' — ' + esc(f.nombre || '') + '</h2>' + calH + '<div class="alert warn" style="margin-top:10px">' + (falta.length ? '<b>Ficha incompleta.</b> Es un borrador y le faltan: ' + esc(falta.join(', ')) + '. Con esas líneas el motor no puede valorar la empresa.' : 'No se pudo calcular: ' + esc(e.message)) + (falta.length ? '<br>' + (sd0 && sd0.completar ? 'La SEC tiene las cuentas completas de ' + esc(sel) + '. «Completar con la SEC» rellena solo lo que falta y verifica lo que coincide; «Sustituir» reemplaza toda la ficha por la de la SEC. ' : 'Pídeselas a una IA con búsqueda web (te preparo el texto) o complétalas a mano en «Revisar datos». ') + '<button class="btn sm" data-v="lineasia">Completar con una IA</button>' + (f.divisa === 'USD' ? ' <button class="btn sm" data-v="contraste">Completar con la SEC</button>' : '') + (sd0 && sd0.completar ? ' <button class="btn sec sm" data-v="nuevoej">Sustituir por la de la SEC</button>' : '') : '') + '</div>' + (U.enlaces ? U.enlaces(sel, 'val') : '') + '<div class="tools"><button class="btn sec sm" data-v="datos">Revisar datos</button></div>' + acciones(f);
    }
    const cons = R.conservador, ref5 = cons.cagr[5].ref, pe = V.precioEntrada(f, cons, o / 100), pt = V.precioEntrada(f, cons, m / 100);
    cargarSEC(); cargarMacro(); const sd = secDe(sel, f); let c12 = null; try { c12 = sd && sd.doce && isN(sd.doce.dv) ? L.revision(D(), sel, sd.doce) : null; } catch (e) { c12 = null; }
    const vm = V.valorMultiplo ? V.valorMultiplo(f, sd && sd.doce) : null, VMT = { chollo: ['g', 'Chollo ahora'], debajo: ['y', 'Algo por debajo'], encima: ['y', 'Algo por encima'], cara: ['r', 'Cara ahora'] };
    let t = 'r', title = 'Cara frente a su valor', sub;
    if (ref5 >= o / 100) { t = 'g'; title = 'Compra: supera tu objetivo'; sub = 'Rentabilidad anual esperada a 5 años: ' + pc(ref5) + ' (objetivo ' + nf(o, 0) + ' %).'; }
    else if (ref5 >= m / 100) { t = 'y'; title = 'Watchlist: buena empresa, precio justo'; sub = 'Rentabilidad esperada ' + pc(ref5) + ': sobre tu mínimo (' + nf(m, 0) + ' %) pero bajo el objetivo. Compra por debajo de ' + nf(pe, 2) + '.'; }
    else if (!isN(ref5)) { t = 'y'; title = 'No valorable con estos supuestos'; sub = 'En el escenario conservador el valor teórico a 5 años no es positivo (pérdidas o EBIT negativo), así que no hay rentabilidad calculable. Revisa los márgenes o descarta la empresa: una valoración value necesita beneficios.'; }
    else sub = 'Rentabilidad esperada ' + pc(ref5) + ', bajo tu mínimo del ' + nf(m, 0) + ' %. Si la tienes, candidata a vender por sobrevaloración.';
    const prima = t === 'g' ? V.realismo(f, sc.conservador, 'conservador', act).find(x => x.cod === 'prima') : null;   // «Compra» que depende de volver a una prima de múltiplo que el mercado ya no paga
    if (prima) { t = 'y'; title = 'Revisar: la compra depende de recuperar un múltiplo alto'; sub = sub + ' ' + prima.txt; }
    const ssp = L.sospechaSplit ? L.sospechaSplit(D(), sel) : null; if (ssp) { t = 'y'; title = 'Revisar antes de decidir: ¿split?'; sub = ssp + ' ' + (sub || ''); }
    if (fi.graves) sub += ' Provisional: hay avisos graves en los datos.';
    if (fi.nivel !== 'profunda') sub += ' Valoración rápida: ' + (fi.nP + fi.nE) + ' de ' + (fi.nA + fi.nP + fi.nE) + ' líneas críticas sin contrastar con el informe anual.';
    if (mo) sub += ' Depende de una hipótesis de margen futuro.';
    const dp = L.diasDesde(f.fecha_precio, hoy());
    h += '<div class="card ver" style="--t:var(--' + { g: 'ok', y: 'warn', r: 'bad' }[t] + ')"><div class="meta">' + esc(sel) + ' — ' + esc(f.nombre || '') + ' · ' + estadoDe(sel) + '</div><h2 class="ver-t">' + title + '</h2><p style="margin:0 0 8px">' + sub + '</p>' + (U.enlaces ? U.enlaces(sel, 'val') : '') +
      '<p class="small mut" style="margin:0 0 8px">En el pesimista: ' + pc(R.pesimista.cagr[5].ref) + ' anual · en el optimista: ' + pc(R.optimista.cagr[5].ref) + '</p>' +
      (pAviso ? '<div class="alert warn" style="margin-bottom:8px">' + esc(pAviso) + '</div>' : '') + '<div class="kpis"><div class="kpi"><span>Precio actual</span><b>' + nf(f.precio, 2) + '</b><span>' + esc(f.divisa) + (pConv ? ' · convertido de ' + esc(pConv.split('→')[0]) : '') + (dp != null ? ' · hace ' + dp + ' d' : '') + '</span></div><div class="kpi"><span>Objetivo a 5 años</span><b>' + (cons.po[5].ref > 0 ? nf(cons.po[5].ref, 2) : '—') + '</b></div>' +
      '<div class="kpi"><span>Entrada para ' + nf(o, 0) + ' %</span><b>' + (pe ? nf(pe, 2) : '—') + '</b></div><div class="kpi"><span>Máximo para ' + nf(m, 0) + ' %</span><b>' + (pt ? nf(pt, 2) : '—') + '</b></div>' +
      (vm && vm.sinBeneficio ? '<div class="kpi"><span>¿Chollo ahora?</span><b>—</b><span class="c-r">EBIT de 12 meses negativo</span></div>' : '') +
      (vm && !vm.sinBeneficio ? '<div class="kpi"><span>A su múltiplo de siempre</span><b>' + nf(vm.valor, 2) + '</b><span class="c-' + VMT[vm.nivel][0] + '">' + VMT[vm.nivel][1] + ' (' + (vm.descuento >= 0 ? '−' : '+') + nf(Math.abs(vm.descuento) * 100, 0) + ' %)' + (vm.doce ? ' · 12 meses' : '') + '</span></div>' : '') + '</div>' +
      '<p class="small" style="margin:8px 0 0"><b>Precio objetivo hoy</b>: ' + (pe && pt ? 'hasta ' + nf(pe, 2) + ' para ganar tu ' + nf(o, 0) + ' % anual; hasta ' + nf(pt, 2) + ' para tu mínimo del ' + nf(m, 0) + ' %' : '—') + '. Es el objetivo a 5 años traído a hoy.' +
      (vm && vm.sinBeneficio ? ' <b>¿Chollo ahora?</b> No hay lectura: en los últimos 12 meses (hasta ' + esc(vm.doce.fin) + ') el EBIT es negativo.' : '') +
      (vm && !vm.sinBeneficio ? ' <b>¿Chollo ahora?</b> Con las cifras ' + (vm.doce ? 'de los últimos 12 meses (hasta ' + esc(vm.doce.fin) + ')' : 'del último año') + ' a sus múltiplos de siempre valdría ' + nf(vm.valor, 2) + ': cotiza ' + nf(Math.abs(vm.descuento) * 100, 0) + ' % ' + (vm.descuento >= 0 ? 'por debajo' : 'por encima') + '. Lectura a corto plazo: supone que esas cifras se mantienen y el múltiplo vuelve a su media.' +
        (vm.raro ? ' <span class="c-y">Ojo: su múltiplo de siempre es ' + nf(vm.ratioHist, 1) + ' veces el de hoy' + (vm.raro === 'alto' ? ' (años de rampa o de euforia en la media): la lectura exagera el chollo.' : ' (años más baratos en la media): la lectura exagera lo cara.') + '</span>' : '') : '') + '</p>' +
      tuPerHtml(f, sc.conservador, cons) +
      (sd && sd.doce ? '<p id="v-doce" class="small' + (Math.abs(sd.doce.de) > 0.25 ? ' c-y' : ' mut') + '" style="margin:6px 0 0"><b>Últimos 12 meses</b> (' + esc(sd.doce.fuente === 'SEC' ? 'SEC' : 'IA, sin verificar') + ', hasta ' + esc(sd.doce.fin) + '): ventas ' + nf(sd.doce.ventas, 0) + ' M' + (isN(sd.doce.dv) ? ' (' + (sd.doce.dv >= 0 ? '+' : '') + nf(sd.doce.dv * 100, 0) + ' %)' : '') + ', EBIT ' + (isN(sd.doce.ebit) && isN(sd.doce.de) ? nf(sd.doce.ebit, 0) + ' M (' + (sd.doce.de >= 0 ? '+' : '') + nf(sd.doce.de * 100, 0) + ' %)' : 'n/d') + ' frente a ' + sd.doce.anio + '.' + (Math.abs(sd.doce.de) > 0.25 ? ' El negocio se ha movido mucho desde el año base: el objetivo a 5 años parte de cifras desfasadas.' : '') + (c12 && isN(c12.antes) && isN(c12.despues) ? ' <b>Contraste</b>: partiendo de esas cifras la rentabilidad esperada a 5 años saldría ' + nf(c12.despues * 100, 1) + ' % frente a ' + nf(c12.antes * 100, 1) + ' % con el año base (solo informativo; la valoración sigue usando el año base).' : '') + '</p>' : '') +
      avisoTipos(f) + (sd && sd.nuevo ? '<div class="alert warn" style="margin-top:8px">La SEC ya tiene el ejercicio ' + sd.nuevo + ' y esta ficha llega a ' + f.anio_base + '. <button class="btn sm" data-v="nuevoej">' + (sd.nuevo - f.anio_base > 1 || f.anio_base < 2020 ? 'Sustituir por los datos de la SEC' : 'Añadir ' + sd.nuevo + ' desde la SEC') + '</button></div>' : '') + '</div>' +
      '<div class="tools"><button class="btn sm" data-v="precio">Precio</button><button class="btn sec sm" data-v="datos">Editar datos</button>' + (f.divisa === 'USD' && !fin ? '<button class="btn sec sm" data-v="contraste">Contrastar con la SEC</button>' : '') + '<button class="btn sec sm" data-v="reset">Restablecer supuestos</button></div>';
    h += calH;
    // escenarios
    const P = fc ? [['g', 'Crecimiento del FCFA2S (%/año)', 100, .5], ['acc', 'Variación acciones (%/año)', 100, .25], ['pfcf', 'P/FCFA2S de salida (x)', 1, 1]] : fin ? [['rote', 'ROTE (%)', 100, .5], ['pdiv', 'Dividendos (% beneficio)', 100, 2.5], ['prec', 'Recompras (% beneficio)', 100, 2.5], ['per', 'PER', 1, .5], ['ptbv', 'P/TBV', 1, .1], ['ke', 'Coste del capital (%)', 100, .5], ['gt', 'Crecimiento largo plazo (%)', 100, .5]] :
      [['g', 'Crecimiento ventas (%/año)', 100, .5], ...(mo ? [['m0', 'Margen EBIT inicial (%)', 100, .5], ['m', 'Margen EBIT objetivo año 5 (%)', 100, .5]] : [['m', 'Margen EBIT (%)', 100, .5]]), ['t', 'Tipo impositivo (%)', 100, .5], ['acc', 'Variación acciones (%/año)', 100, .25], ['per', 'PER', 1, .5], ['pfcf', 'P/FCF', 1, .5], ['ev_ebitda', 'EV/EBITDA', 1, .5], ['ev_ebit', 'EV/EBIT', 1, .5]];
    const fd = D().fichas[sel], DEF = V.defaults(f), nMan = ESC.reduce((t, s) => t + P.filter(([k]) => esManual(fd, s, k)).length, 0);
    const btnMult = fc || fin || mo ? '' : '<button class="btn sec sm" data-v="multguia">Múltiplos históricos</button>';
    const origenMult = (fc || fin || mo ? '' : L.provisional(f) ? '<p class="small c-y" style="margin:0 0 6px">Múltiplos genéricos (15x/15x/9x/11x): provisional. <button class="btn sec sm" data-v="multpropios">Calcular múltiplos propios</button></p>' : f.mult_hist_auto ? '<p class="small mut" style="margin:0 0 6px">Múltiplos propios calculados el ' + esc(f.mult_hist_auto.fecha) + ' (mediana de ' + nf(Math.max.apply(null, [f.mult_hist_auto.n.per || 0, f.mult_hist_auto.n.pfcf || 0]), 0) + ' cierres de ejercicio).</p>' : '') + (btnMult ? '<p class="small" style="margin:0 0 6px">' + btnMult + ' <span class="mut">PER, P/FCF, EV/EBITDA y EV/EBIT «de siempre»: corrígelos ahí y se aplican a los tres escenarios.</span></p>' : '');
    h += sec('esc', 'Escenarios y supuestos', 'edita cualquier celda', origenMult + (mo ? '' : '<p class="small"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-v-cic' + (f.ciclica ? ' checked' : '') + ' style="width:auto;min-height:0"> Tratar como cíclica (usa la media de todo el ciclo y restablece supuestos)</label></p>') +
      '<div class="tw"><table class="tbl"><thead><tr><th></th>' + ESC.map(s => '<th>' + ENAME[s] + '</th>').join('') + '</tr></thead><tbody>' +
      P.map(([k, n, mul, st]) => '<tr><td>' + esc(n) + '</td>' + ESC.map(s => { const man = esManual(fd, s, k), au = DEF[s] && isN(DEF[s][k]) ? +(DEF[s][k] * mul).toFixed(3) : null;
        return '<td>' + numIn('data-sc="' + s + '" data-k="' + k + '" data-mul="' + mul + '" aria-label="' + ENAME[s] + ' ' + esc(n) + (man ? ' (puesto a mano)' : '') + '"' + (man ? ' class="man" title="Puesto a mano. Automático: ' + (au == null ? '—' : String(au).replace('.', ',')) + '. Vacía la celda para volver a él."' : '') + (au != null ? ' placeholder="' + au + '"' : ''), isN(sc[s][k]) ? sc[s][k] * mul : null, st) + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table></div>' +
      (nMan ? '<p class="small" style="margin:6px 0 0"><span class="man-dot"></span> ' + nMan + ' celda' + (nMan > 1 ? 's' : '') + ' puesta' + (nMan > 1 ? 's' : '') + ' a mano (resaltadas). Para corregir una, escribe el valor bueno; para volver al automático, <b>vacíala</b>. Cada cambio se puede deshacer.</p>' : '<p class="small mut" style="margin:6px 0 0">Todo automático. Si cambias una celda, solo esa queda fija; vaciarla la devuelve al automático.</p>'));
    // resultados
    const rows = fc ? [['P/FCFA2S (único método)', r => r.po[5].pfcf, 'po', 1], ['Referencia · 3 años', r => r.cagr[3].ref, 'c', 1], ['Referencia · 5 años', r => r.cagr[5].ref, 'c', 1]] : fin ? [['PER', r => r.po[5].per, 'po'], ['P/TBV (tope ROE)', r => r.po[5].ptbv, 'po'], ['Referencia', r => r.po[5].ref, 'po', 1], ['PER · 5 años', r => r.cagr[5].per, 'c'], ['P/TBV · 5 años', r => r.cagr[5].ptbv, 'c'], ['Referencia · 3 años', r => r.cagr[3].ref, 'c', 1], ['Referencia · 5 años', r => r.cagr[5].ref, 'c', 1]] :
      [['PER', r => r.po[5].per, 'po'], ['P/FCF', r => r.po[5].pfcf, 'po'], ['EV/EBITDA', r => r.po[5].ev_ebitda, 'po'], ['EV/EBIT', r => r.po[5].ev_ebit, 'po'], ['Referencia', r => r.po[5].ref, 'po', 1],
        ['PER o P/FCF · 5 años', r => r.cagr[5].perpfcf, 'c'], ['EV/EBITDA · 5 años', r => r.cagr[5].ev_ebitda, 'c'], ['EV/EBIT · 5 años', r => r.cagr[5].ev_ebit, 'c'], ['Referencia · 3 años', r => r.cagr[3].ref, 'c', 1], ['Referencia · 5 años', r => r.cagr[5].ref, 'c', 1]];
    h += sec('res', 'Precio objetivo y rentabilidad', 'objetivo ' + nf(o, 0) + ' % · mínimo ' + nf(m, 0) + ' %', '<div class="tw"><table class="tbl"><thead><tr><th></th>' + ESC.map(s => '<th>' + ENAME[s] + '</th>').join('') + '</tr></thead><tbody>' +
      rows.map(r => '<tr' + (r[3] ? ' style="font-weight:700"' : '') + '><td>' + r[0] + '</td>' + ESC.map(s => { const v = r[1](R[s]); return r[2] === 'po' ? '<td>' + nf(v, 2) + '</td>' : '<td class="c-' + (isN(v) ? (v >= o / 100 ? 'g' : v >= m / 100 ? 'y' : 'r') : '') + '">' + (isN(v) ? pc(v) : '—') + '</td>'; }).join('') + '</tr>').join('') + '</tbody></table></div><p class="small mut">Precios en ' + esc(f.divisa) + '. Las rentabilidades incluyen dividendo.</p>');
    if (fc) { const mx = L.matrizEntrada(d, sel); if (mx) h += sec('mx', 'Precio máximo de compra según rentabilidad exigida', 'escenario base · horizonte ' + nf(mx.hor, 2) + ' años', '<p class="small mut" style="margin:0 0 6px">Precio máximo para ganar esa rentabilidad anual si sales a cada múltiplo de FCFA2S (crecimiento del escenario base). ' + esc(mx.divisa) + (mx.cotizacion ? ' / ' + esc(mx.cotizacion) : '') + '. Hoy: ' + nf(mx.precio, 0) + ' ' + esc(mx.divisa) + '.</p><div class="tw"><table class="tbl"><thead><tr><th>Rentab.</th>' + mx.mults.map(x => '<th>' + x + 'x</th>').join('') + '</tr></thead><tbody>' + mx.filas.map(r => '<tr><td>' + nf(r.r * 100, 0) + ' %</td>' + r.celdas.map(c => '<td class="c-' + (isN(c.precio) && c.precio >= mx.precio ? 'g' : '') + '">' + (isN(c.precio) ? nf(c.precio, 0) + ' ' + esc(mx.divisa) + (isN(c.cot) ? '<br><span class="mut small">' + nf(c.cot, 0) + ' ' + esc(mx.cotizacion) + '</span>' : '') : '—') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'); }
    // realismo
    const al = []; ESC.forEach(s => { V.realismo(f, sc[s], s, act).forEach(x => al.push({ n: s === 'optimista' && x.nivel === 'r' ? 'y' : x.nivel, txt: ENAME[s] + ': ' + x.txt })); });
    let extra = '';
    if (!fin) {
      const dcf = V.dcfInverso(f, 0.10, 0.03), gh = V.cagr(f.hist.ventas, 5);
      if (dcf) extra += '<li id="v-dcf" class="y"><b>DCF inverso</b>: con 10 % exigido y 3 % a perpetuidad, el precio descuenta un crecimiento del FCF de ' + (dcf.g == null ? 'más de un 60 %' : pc(dcf.g)) + ' anual 10 años. Ventas históricas a 5 años: ' + pc(gh) + '. Solo contraste.</li>';
      const ep = V.epv ? V.epv(f, sc.conservador) : null;
      if (ep && isN(ep.respaldo)) extra += '<li class="y"><b>Sin crecimiento (EPV)</b>: con el margen del conservador (' + pc(sc.conservador.m) + ') y un 10 % exigido, el negocio de hoy vale ' + nf(ep.valor, 2) + ' por acción: respalda el ' + nf(Math.max(0, ep.respaldo) * 100, 0) + ' % del precio; el resto lo paga el crecimiento. Solo contraste.</li>';
      if (vm && !vm.sinBeneficio) extra += '<li class="y"><b>Valor a su múltiplo histórico</b>: ' + [['per', 'PER'], ['pfcf', 'P/FCF'], ['ev_ebitda', 'EV/EBITDA'], ['ev_ebit', 'EV/EBIT']].filter(([k]) => isN(vm.porMetodo[k])).map(([k, n]) => n + ' ' + nf(vm.porMetodo[k], 2)).join(' · ') + ' → mediana ' + nf(vm.valor, 2) + '. Si el último ejercicio fue excepcional (bueno o malo) o los múltiplos históricos son de años raros, esta lectura engaña: mira el objetivo a 5 años.</li>';
      const mio = V.margenImplicito(f, sc.conservador, o / 100);
      extra += '<li class="y"><b>Margen implícito</b>: para ganar un ' + nf(o, 0) + ' % anual el margen EBIT tendría que ser ' + (mio == null ? 'imposible (>95 %)' : pc(mio)) + '. Solo contraste.</li>';
    }
    h += sec('real', 'Control de realismo', al.length ? al.length + ' aviso(s)' : 'sin avisos', '<ul class="al crl">' + (al.length ? al.map(x => '<li class="cr s-' + x.n + '"><span class="bdg">' + ({ g: '✓', y: '!', r: '✕' }[x.n] || '!') + '</span><div>' + esc(x.txt) + '</div></li>').join('') : '<li class="cr s-g"><span class="bdg">✓</span><div>Los supuestos están dentro de lo que la empresa ha hecho.</div></li>') + extra + '</ul>');
    // fiabilidad
    h += sec('dat', 'Fiabilidad de los datos', fi.puntuacion + ' % · ' + fi.nivel, '<ul class="crl">' + (fi.avisos.length ? fi.avisos.map(x => '<li class="cr s-' + x.nivel + '"><span class="bdg">' + ({ g: '✓', y: '!', r: '✕' }[x.nivel] || '!') + '</span><div>' + esc(x.txt) + '</div></li>').join('') : '<li class="cr s-g"><span class="bdg">✓</span><div>Sin avisos.</div></li>') + '</ul>' +
      (f.fecha_datos ? '<p class="small mut">Datos de ' + esc(f.fecha_datos) + (f.fuentes && f.fuentes.length ? ' · ' + esc(f.fuentes.map(x => (x && typeof x === 'object' ? (x.campo ? x.campo + ': ' : '') + String(x.fuente || '').split(':')[0].split(' (')[0] : String(x))).filter((x, i, a) => a.indexOf(x) === i).join(' · ')) : '') + '</p>' : '') + (Array.isArray(f.notas) && f.notas.length ? '<details><summary class="small">Notas de la ficha (' + f.notas.length + ')</summary><ul class="small">' + f.notas.map(n => '<li>' + esc(n) + '</li>').join('') + '</ul></details>' : ''));
    return h + (U.historialResultados ? U.historialResultados(sel) : '') + acciones(f);
  }
  const acciones = f => '<div class="tools" style="margin-top:12px"><button class="btn sec sm" data-v="estado">' + (estadoDe(sel) === 'cartera' ? 'Está en cartera' : estadoDe(sel) === 'candidata' ? 'Pasar a watchlist' : 'Marcar candidata') + '</button><button class="btn sec sm" data-v="copiar">Copiar ficha (JSON)</button><button class="btn sec sm" data-v="borrar">Eliminar ficha</button></div>';

  U.vistas.valoracion = () => sel ? vistaDetalle() : vistaLista();

  /* ───── Diálogos ───── */
  function precioDlg() {
    const d = D(), f = d.fichas[sel], p = L.precioFicha(d, sel);
    U.dlg('<h2>Precio · ' + esc(sel) + '</h2><p class="small mut">Ahora: ' + nf(p.precio, 2) + ' ' + esc(f.divisa) + (p.fecha ? ' (' + esc(p.fecha) + ')' : '') + '. El precio automático se actualiza solo; uno manual vale hasta que haya otro más reciente.</p>' + U.campo('v-px', 'Precio (' + esc(f.divisa) + ')', '', 'number') +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="v-px-ok">Guardar</button></div>', dd => {
      const k = sel, acc = () => { const v = parseFloat(U.val('v-px').replace(',', '.')); if (!(v > 0)) return { ok: false, msg: 'Precio no válido' }; const dd2 = D(), ff = dd2.fichas[k];
        dd2.precios[k + '@ficha'] = { ticker: k, precio: v, divisa: ff.divisa, fecha_precio: hoy(), fuente: 'manual', actualizado: new Date().toISOString() }; ff.precio = v; ff.fecha_precio = hoy(); return { ok: true, msg: 'Precio guardado' }; };
      const ctrl = U.autoguardar(dd, { guardar: () => { const r = acc(); if (r.ok) ctrl.listo(); return r; } });
      dd.querySelector('#v-px-ok').onclick = () => { const r = acc(); if (!r.ok) return U.toast(r.msg); ctrl.listo(); U.guardar(r); }; });
  }
  function datosDlg() {
    const f = D().fichas[sel], h = f.hist, an = f.anios || [];
    const fin = V.isFin(f), CR = [['A', 'Informe anual'], ['P', 'Fuente pública'], ['E', 'Estimado']];
    U.dlg('<h2>Datos · ' + esc(sel) + '</h2><p class="small mut">Importes en millones. Marca «Informe anual» cuando lo hayas contrastado con el documento. Desliza la tabla para ver todos los años.</p>' +
      '<div class="f2">' + U.campo('v-nom', 'Nombre', f.nombre || '') + U.campo('v-tk', 'Ticker (el de los precios)', sel) + '</div><p class="small mut" style="margin:0 0 6px">Si lo cambias (ej. NRO → NRO.PA) se actualiza en la ficha, los precios, el cribado, los resultados, la cartera y la lista de símbolos de precios.</p><div class="f2">' + U.campo('v-div', 'Dividend yield (%)', isN(f.dividend_yield) ? +(f.dividend_yield * 100).toFixed(2) : '', 'number') + '</div>' +
      '<div class="tw"><table class="tbl"><thead><tr><th>Línea</th>' + an.map(a => '<th>' + a + '</th>').join('') + '<th>Origen</th></tr></thead><tbody>' +
      linesOf(f).map(([k, n]) => '<tr><td style="min-width:150px">' + esc(n) + '</td>' + an.map((a, j) => '<td>' + numIn('class="hc" data-k="' + k + '" data-j="' + j + '" style="min-width:78px"', h[k] && h[k][j]) + '</td>').join('') + '<td><select data-cf="' + k + '">' + CR.map(([c, t]) => '<option value="' + c + '"' + ((f.conf || {})[k] === c ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></td></tr>').join('') + '</tbody></table></div>' +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="v-ds">Guardar</button></div>', dd => {
      /* Lo cambiado no se pierde: si cierras con la ✕, «atrás» o fuera de la ventana (o sales de la app) con cambios, se guardan solos (con Deshacer).
         Solo «Cancelar» los descarta. */
      let sucio = false, hecho = false;
      dd.addEventListener('input', e => { if (e.target.closest('.dlg-in')) sucio = true; }); dd.addEventListener('change', e => { if (e.target.closest('.dlg-in')) sucio = true; });
      const canc = dd.querySelector('.acts [data-a="cerrar"]'); if (canc) canc.addEventListener('click', () => { hecho = true; }, true);
      const alCerrar = () => { U.alOcultar = (U.alOcultar || []).filter(x => x !== alOcultar); if (hecho || !sucio) return; hecho = true; U.conDeshacer(() => guardarDatos('Cambios guardados al cerrar')); };
      const alOcultar = () => { if (!hecho && sucio) { hecho = true; U.conDeshacer(() => guardarDatos('Cambios guardados')); } };
      dd.addEventListener('close', alCerrar, { once: true }); U.alOcultar = (U.alOcultar || []).concat([alOcultar]);
      const guardarDatos = msg => {
        const tkNuevo = (U.val('v-tk') || sel).trim().toUpperCase();
        if (tkNuevo !== sel) { if (!L.tickerValido(tkNuevo)) return { ok: false, msg: 'Ticker no válido: letras, números, punto o guion (ej. NRO.PA)' }; if (D().fichas[tkNuevo] || (D().cribado || {})[tkNuevo]) return { ok: false, msg: 'Ya existe el ticker ' + tkNuevo }; }
        const g = clone(f); g.nombre = U.val('v-nom') || g.nombre; const dy = parseFloat(U.val('v-div').replace(',', '.')); if (isFinite(dy)) g.dividend_yield = dy / 100; else delete g.dividend_yield;
        dd.querySelectorAll('.hc').forEach(el => { const k = el.dataset.k, j = +el.dataset.j, v = el.value.trim() === '' ? null : parseFloat(el.value.replace(',', '.')); if (!g.hist[k]) g.hist[k] = an.map(() => null); g.hist[k][j] = isFinite(v) ? v : null; });
        g.conf = g.conf || {}; dd.querySelectorAll('[data-cf]').forEach(el => { g.conf[el.dataset.cf] = el.value; });
        g.fecha_datos = hoy(); delete g._borrador; D().fichas[sel] = g;
        if (tkNuevo !== sel) { const viejo = sel, r = L.renombrarTicker(D(), viejo, tkNuevo); if (!r.ok) return { ok: false, msg: r.error }; sel = tkNuevo; if (U.tickerRenombrado) U.tickerRenombrado(viejo, tkNuevo); simboloRenombrado(viejo, tkNuevo); return { ok: true, msg: 'Ticker cambiado: ' + viejo + ' → ' + tkNuevo }; }
        return { ok: true, msg: msg || 'Datos guardados' }; };
      dd.querySelector('#v-ds').onclick = () => { hecho = true; const r = guardarDatos(); if (!r || !r.ok) { hecho = false; return U.toast((r && r.msg) || 'No se pudo guardar'); } U.guardar(r); };
    });
  }
  const KEYS = f => linesOf(f).map(x => x[0]);
  function schemaTxt(fin) {
    return 'Responde SOLO con un JSON (sin texto fuera del JSON) con este formato:\n{"nombre":"...","divisa":"USD","leases_ok":true,"anios":[2021,2022,2023,2024,2025],"hist":{' + (fin ? LINES_FIN : LINES).map(x => '"' + x[0] + '":[n,n,n,n,n]').join(',') +
      '},"precio_actual":n,"dividend_yield":0.0,"notas":["avisos útiles: reexpresiones, partidas puntuales…"],"dudas":["cifras de las que no estés seguro"]}\nCada serie tiene EXACTAMENTE tantos valores como "anios" (orden ascendente, años de cierre del ejercicio) y null donde falte el dato. Importes en MILLONES de la divisa de reporte; acciones en millones; intereses, impuestos y capex en positivo. ' +
      'Usa solo datos de los informes anuales (10-K/20-F/memoria) y no inventes ninguno. Deja null lo que no encuentres.';
  }
  function nuevaDlg(tk0) {
    const c0 = tk0 && (D().cribado || {})[tk0];
    U.dlg('<h2>Nueva ficha</h2><div class="f2">' + U.campo('n-tk', 'Ticker', tk0 || '', 'text', 'autocapitalize="characters"') + U.campo('n-nom', 'Nombre', c0 && c0.nombre || '') + U.campo('n-div', 'Divisa de reporte', 'USD') +
      '<div><label for="n-tipo">Tipo</label><select id="n-tipo"><option value="industrial">Empresa normal</option><option value="banco">Banco</option><option value="seguro">Aseguradora</option><option value="arrendador">Arrendador</option></select></div></div>' +
      '<p class="small mut">Crea la ficha vacía y rellena las cuentas a mano, o pega el JSON de una IA (usa «Copiar prompt», pégalo en el asistente junto con el informe anual y vuelve con la respuesta).</p>' +
      '<div class="tools"><button class="btn sec sm" id="n-cp">Copiar prompt</button></div><label>JSON de la IA (opcional)</label><textarea id="n-json" rows="5" placeholder="{...}"></textarea>' +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="n-ok">Crear</button></div>', dd => {
      dd.querySelector('#n-cp').onclick = async () => { const t = schemaTxt(dd.querySelector('#n-tipo').value !== 'industrial'); try { await navigator.clipboard.writeText(t); U.toast('Prompt copiado'); } catch (e) { dd.querySelector('#n-json').value = t; U.toast('Copia el texto del recuadro'); } };
      dd.querySelector('#n-ok').onclick = () => {
        const tk = U.val('n-tk').toUpperCase().replace(/[^A-Z0-9_\-.~:@+]/g, ''); if (!tk) return U.toast('Escribe el ticker'); if (D().fichas[tk]) return U.toast('Ya existe una ficha de ' + tk);
        const tipo = dd.querySelector('#n-tipo').value, fin = tipo !== 'industrial'; let o = {};
        const raw = dd.querySelector('#n-json').value.trim();
        if (raw) { o = L.jsonDeIA(raw, x => !Array.isArray(x) && (x.anios || x.hist || x.nombre)); if (!o || Array.isArray(o)) return U.toast('No encuentro un JSON válido en lo que has pegado'); }
        const an = Array.isArray(o.anios) && o.anios.length ? o.anios.map(Number) : (() => { const y = new Date().getFullYear() - 1; return [y - 4, y - 3, y - 2, y - 1, y]; })(), n = an.length;
        const f = { ticker: tk, nombre: o.nombre || U.val('n-nom') || tk, divisa: (o.divisa || U.val('n-div') || 'USD').toUpperCase(), anio_base: an[n - 1], anios: an, leases_ok: fin ? true : o.leases_ok !== false, hist: {}, conf: {}, fuentes: [], notas: [].concat(o.notas || [], (o.dudas || []).map(x => 'Duda de la extracción: ' + x)), fecha_datos: hoy(), _borrador: true };
        if (fin) f.tipo = tipo;
        KEYS(f).forEach(k => { const s = o.hist && Array.isArray(o.hist[k]) ? o.hist[k] : null; if (s && s.length !== n) return U.toast('La serie ' + k + ' tiene ' + s.length + ' valores y hay ' + n + ' años'), (f._err = 1); f.hist[k] = s ? s.map(v => isN(v) ? v : null) : an.map(() => null); f.conf[k] = s && s.some(isN) ? 'P' : 'E'; });
        if (f._err) return;
        if (isN(o.precio_actual)) { f.precio = o.precio_actual; f.fecha_precio = hoy(); f.fuente_precio = 'asistente de IA'; } if (isN(o.dividend_yield)) f.dividend_yield = o.dividend_yield;
        D().fichas[tk] = f; sel = tk; U.guardar({ ok: true, msg: 'Ficha creada' + (raw ? '' : ': rellena las cuentas en «Editar datos»') });
      };
    });
  }

  /* Fuerza la relectura del índice de informes (Drive) y rehace las fichas borrador con él. Las fichas completas no se tocan: solo avisa si el informe trae un ejercicio más nuevo. */
  async function releerInformes() {
    const msg = h => U.dlg('<h2>Releer informes</h2><p class="small">' + h + '</p><div class="acts"><button class="btn" data-a="cerrar">Vale</button></div>');
    const d = D(); let via = 'índice ya cargado en la app';
    if (Drive.estado().conectado) { U.toast('Leyendo el índice de informes en Drive…'); const r = await Drive.releerInformes(); if (r.msg) return msg('No he podido leer Drive: ' + r.msg); via = 'Drive (' + r.n + ' empresas, generado ' + String(r.generado || '?').slice(0, 16).replace('T', ' ') + ')'; }
    const I = Store.get().informes, emp = (I && I.empresas) || [], enlazadas = (Logic.informes(d, hoy()) || { lista: [] }).lista;
    if (!emp.length) return msg('No hay índice de informes. En tu PC ejecuta python herramientas/indice_informes.py --drive (o carga el archivo en Ajustes) y vuelve a pulsar.');
    const rehechas = [], nuevas = [], sinDatos = [];
    Object.keys(d.fichas).forEach(k => {
      const f = d.fichas[k], e = enlazadas.find(x => (x.tk || '').toUpperCase() === k.toUpperCase()); if (!e) return;
      const an = ((e.datos || {}).anios || []).map(Number), ult = an.length ? Math.max.apply(null, an) : null;
      if (f._borrador) { const n = DatosWeb.aFichaInformes(e, hoy(), L.divisaCotizacion(D(), k)); if (n) { n.precio = f.precio; n.precio_fecha = f.precio_fecha; d.fichas[k] = n; rehechas.push(k + ' (hasta ' + ult + ')'); } else sinDatos.push(k); }
      else if (ult && Number(f.anio_base) < ult) nuevas.push(k + ': ficha ' + f.anio_base + ' → informes ' + ult);
    });
    if (rehechas.length) { Store.save(); U.render(); }
    msg('Leído desde ' + via + '.' + (rehechas.length ? '<br><br><b>Fichas borrador rehechas:</b> ' + esc(rehechas.join(', ')) : '<br><br>No había fichas borrador que rehacer.') + (nuevas.length ? '<br><br><b>Fichas completas con ejercicio más nuevo en los informes</b> (no las toco; actualízalas con «Nuevo ejercicio»): ' + esc(nuevas.join('; ')) : '') + (sinDatos.length ? '<br><br><b>Sin cifras suficientes en el CSV:</b> ' + esc(sinDatos.join(', ')) : ''));
  }

  /* ───── Eventos ───── */
  const restore = fn => { const y = window.scrollY; fn(); U.render(); window.scrollTo(0, y); };
  U.clicks.push(e => {
    const t = e.target.closest('[data-v]'); if (!t) return false; const a = t.dataset.v, d = D();
    if (a === 'nueva') nuevaDlg();
    else if (a === 'nuevade') nuevaDlg(t.dataset.k);
    else if (a === 'cal') accionCal(t.dataset.k, t.dataset.ac);
    else if (a === 'multglobal') calcularMult(null);
    else if (a === 'multpropios') calcularMult([sel]);
    else if (a === 'multguia') multGuiaDlg(sel);
    else if (a === 'deshacermult') { const ks = L.deshacerMultiplos(d); Store.save(); restore(() => {}); U.toast('Deshechos los múltiplos automáticos de ' + ks.length + ' fichas'); }
    else if (a === 'releer') releerInformes();
    else if (a === 'abrir') { sel = t.dataset.k; U.render(); window.scrollTo(0, 0); }
    else if (a === 'abrir-tk') U.abrirFicha(t.dataset.k);
    else if (a === 'volver') { sel = null; U.render(); }
    else if (a === 'precio') precioDlg();
    else if (a === 'datos') datosDlg();
    else if (a === 'nuevoej') nuevoEjercicio(sel);
    else if (a === 'lineasia') lineasIA(sel);
    else if (a === 'contraste') contrasteSEC(sel);
    else if (a === 'reset') { const k = sel; U.conDeshacer(() => { delete D().fichas[k].escenarios; return { ok: true, msg: 'Supuestos restablecidos: todo automático' }; }); }
    else if (a === 'estado') { const f = d.fichas[sel], e0 = estadoDe(sel); if (e0 === 'cartera') U.toast('Está en tu cartera: se gestiona en la pestaña Cartera'); else { if (e0 === 'candidata') delete f.estado; else f.estado = 'candidata'; Store.save(); restore(() => {}); } }
    else if (a === 'copiar') { const t2 = JSON.stringify(d.fichas[sel], null, 1); (navigator.clipboard ? navigator.clipboard.writeText(t2) : Promise.reject()).then(() => U.toast('Ficha copiada'), () => U.toast('No se pudo copiar')); }
    else if (a === 'borrar') { if (enCartera(sel)) return U.toast('Está en tu cartera: no se puede borrar su ficha'), true; U.conDeshacer(() => { const k = sel; delete d.fichas[k]; delete d.precios[k + '@ficha']; sel = null; return { ok: true, msg: 'Ficha de ' + k + ' eliminada' }; }); }
    else return false;
    return true;
  });
  U.changes.push(e => {
    const t = e.target;
    if (e.type === 'input' && t.id === 'v-q') { filtro = t.value; U.render(); const q = document.getElementById('v-q'); if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } return; }
    if (e.type !== 'change' || !sel || !D().fichas[sel]) return;
    const f = D().fichas[sel];
    if (t.dataset && t.dataset.sc) {
      const s = t.dataset.sc, k = t.dataset.k, mul = parseFloat(t.dataset.mul), txt = String(t.value).trim(), v = parseFloat(txt.replace(',', '.'));
      if (txt && !isFinite(v)) return U.toast('No es un número válido');
      const aut = V.defaults(fichaCon(sel))[s][k], nom = (t.getAttribute('aria-label') || k).replace(/ \(puesto a mano\)$/, ''), y = window.scrollY;
      U.conDeshacer(() => {
        f.escenarios = f.escenarios || {}; const e = f.escenarios[s] = f.escenarios[s] || {}, nuevo = txt ? v / mul : null;
        if (nuevo == null || (isN(aut) && Math.abs(nuevo - aut) * mul < 0.0005 + 1e-9)) delete e[k]; else e[k] = nuevo;   // misma precisión que se muestra (3 decimales)   // vacía o igual al automático: vuelve al automático
        const D0 = V.defaults(fichaCon(sel));   // de paso, lo que coincide con el automático deja de estar fijo (fichas antiguas lo guardaban todo)
        ESC.forEach(x => { const ex = f.escenarios[x]; if (!ex) return; Object.keys(ex).forEach(c => { if (!(x === s && c === k) && isN(ex[c]) && D0[x] && isN(D0[x][c]) && Math.abs(ex[c] - D0[x][c]) < 1e-9) delete ex[c]; }); if (!Object.keys(ex).length) delete f.escenarios[x]; }); if (!Object.keys(f.escenarios).length) delete f.escenarios;
        return { ok: true, msg: nom + (nuevo == null || !esManual(f, s, k) ? ': vuelve al automático (' + (isN(aut) ? nf(aut * mul, 2) : '—') + ')' : ' = ' + nf(nuevo * mul, 2) + ' (a mano)') };
      });
      window.scrollTo(0, y);
    }
    else if (t.hasAttribute && t.hasAttribute('data-v-peru')) {
      const txt = String(t.value).trim(), v = parseFloat(txt.replace(',', '.')), k = sel, y = window.scrollY;
      if (txt && !(v > 0 && v <= 100)) return U.toast('Escribe un PER entre 1 y 100');
      U.conDeshacer(() => { const ff = D().fichas[k]; if (txt) ff.per_usuario = { per: v, fecha: hoy() }; else delete ff.per_usuario; return { ok: true, msg: txt ? 'Tu PER ' + nf(v, 1) + ' guardado' : 'Tu PER quitado: solo la valoración del sistema' }; });
      window.scrollTo(0, y);
    }
    else if (t.hasAttribute && t.hasAttribute('data-v-cic')) { f.ciclica = t.checked; delete f.escenarios; Store.save(); restore(() => {}); }
  });
  document.addEventListener('toggle', e => { const s = e.target && e.target.dataset && e.target.dataset.vSec; if (s) abiertos[s] = e.target.open ? 1 : 0; }, true);
})();
