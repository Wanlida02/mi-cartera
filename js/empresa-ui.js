/* Navegación por empresas (v97): Resumen, Cartera e Ideas son las pantallas principales; cada empresa tiene su página con cinco apartados
   (Resumen · Valoración · Cribado · Resultados · Informes). Valoración y Cribado reutilizan el detalle de sus módulos.
   Las ideas del agente vienen de tu Google Drive (mi-cartera-ideas.json); no están en el repositorio. */
(function () {
  const L = Logic, U = window.UI, { esc, nf, eur, money, pct, cls } = U, D = () => Store.get(), isN = L.isN;
  const posicionesDe = tk => D().posiciones.map((p, i) => ({ p, i })).filter(x => L.tickerDe(D(), x.p) === tk);
  const p1 = x => nf(x * 100, 1) + ' %';

  /* ───── Ideas del agente ───── */
  let IDEAS = null;
  /* Ideas vigentes con su precio más reciente (feed de precios o el que apuntó el agente). Las que ya tienes en cartera o en la watchlist no se repiten */
  U.ideasAgente = () => {
    IDEAS = Drive.ideas(); if (!IDEAS) return [];
    const d = D();
    return IDEAS.ideas.filter(x => x && x.tk && x.entrada > 0 && !posicionesDe(x.tk).length && !(d.fichas[x.tk] && d.fichas[x.tk].estado === 'watchlist')).map(x => {
      const pr = d.precios[x.tk], nuevo = pr && pr.precio > 0 && pr.divisa === x.divisa && (pr.fecha_precio || '') >= (x.fecha || '');
      const precio = nuevo ? pr.precio : x.precio; return Object.assign({}, x, { precio, fecha: nuevo ? pr.fecha_precio : x.fecha, max: x.maximo, dist: precio > 0 ? precio / x.entrada - 1 : null });
    }).sort((a, b) => (a.dist ?? 9) - (b.dist ?? 9));
  };
  const distPill = x => x == null ? '' : '<span class="pill ' + (x <= 0 ? 'ok' : '') + '">' + pct(x, 0) + '</span><div class="meta">vs entrada</div>';
  const ley = '<p class="med-ley mut small"><span><i class="z1"></i>hasta el precio de entrada</span><span><i class="z2"></i>hasta el máximo</span><span><b></b>precio actual</span></p>';
  const filaIdea = x => '<details class="idea"><summary><div class="main"><div class="name">' + esc(x.nombre) + '</div><div class="meta">' + esc(x.que || '') + ' · ' + esc(x.bolsa || '') + '</div>' +
    '<div class="meta">Precio ' + money(x.precio, x.divisa) + ' · entrada ' + money(x.entrada, x.divisa) + '</div>' + U.medidor(x) + '</div><div class="num">' + distPill(x.dist) + '</div></summary>' +
    '<div class="idea-d"><p><b>Por qué</b> ' + esc(x.por || '') + '</p><p><b>Riesgo</b> ' + esc(x.riesgo || '') + '</p><p class="mut small">' + esc(x.tk) + ' · precio del ' + esc(U.fLarga(x.fecha || L.today())) + '. Entradas de una valoración rápida: falta el análisis a fondo.</p>' +
    '<div class="tools">' + (D().cribado && D().cribado[x.tk] || D().fichas[x.tk] ? '<button class="btn sm" data-go="pos" data-tk="' + esc(x.tk) + '">Abrir</button>' : U.encargoHtml ? U.encargoHtml(x.tk, true) : '') + '<button class="btn sec sm" data-a="comprar" data-tk="' + esc(x.tk) + '">Comprar</button></div></div></details>';

  U.vistas.ideas = () => {
    const d = D(), Da = L.dashboard(d), ag = U.ideasAgente(), W = Da.watch.concat(Da.watchResto);
    const sinVal = Object.keys(d.fichas).filter(k => d.fichas[k].estado === 'watchlist' && !posicionesDe(k).length && !W.some(v => v.tk === k));
    let h = U.avisoPrecios();
    const wl = '<section><div class="sec-t"><h2>Watchlist <span class="mut small">' + (W.length + sinVal.length) + '</span></h2></div><div class="card">' + (W.length ? ley + W.map(v => U.filaVal(v, distPill(v.distEntrada))).join('') : sinVal.length ? '' : '<div class="empty">Aún no sigues ninguna empresa.</div>') +
      sinVal.map(k => { const v = L.valoracion(d, k) || {}; return '<div class="row click" data-go="val" data-tk="' + esc(k) + '"><div class="main"><div class="name">' + esc(d.fichas[k].nombre || k) + '</div><div class="meta">' + esc(k) + ' · ' + esc(v.error || 'sin valorar') + '</div></div><span class="pill warn">sin valorar</span></div>'; }).join('') + '</div></section>';
    const rec = '<section><div class="sec-t"><h2>Recomendadas por el agente <span class="mut small">' + (IDEAS ? U.fLarga(IDEAS.actualizado) : '') + '</span></h2></div><div class="card">' + (ag.length ? ag.map(filaIdea).join('') : '<div class="empty">' + (IDEAS ? 'Ninguna idea nueva esta semana.' : (Drive.estado().conectado ? 'Aún no han llegado ideas a tu Drive.' : 'Las ideas se guardan en tu Google Drive. Conéctalo en Ajustes para verlas.')) + '</div>') + '</div></section>';
    h += '<div class="duo">' + wl + rec + '</div>';
    const pasan = Object.keys(d.cribado || {}).filter(k => !posicionesDe(k).length && U.cribadoPasa && U.cribadoPasa(k) && (d.fichas[k] || {}).estado !== 'watchlist').sort();
    if (pasan.length) h += '<div class="sec-t"><h2>Pasan el cribado <span class="mut small">' + pasan.length + ' fuera de la watchlist</span></h2></div><div class="card">' + pasan.map(k => {
      const v = d.fichas[k] ? L.valoracion(d, k) : null, ok = v && isN(v.ref);
      return '<div class="row click" data-go="pos" data-tk="' + esc(k) + '"><div class="main"><div class="name">' + esc(U.nombreDe(k)) + '</div><div class="meta">' + esc(k) + (ok ? ' · precio ' + money(v.precio, v.divisa) + ' · entrada ' + money(v.entrada, v.divisa) : '') + '</div></div><div class="num">' + (ok ? '<span class="pill ' + tono(v) + '">' + p1(v.ref) + '</span><div class="meta">anual a 5 años</div>' : '<span class="pill">sin valorar</span>') + '</div></div>'; }).join('') + '</div>';
    return h;
  };

  /* ───── Más (móvil): las listas completas ───── */
  U.vistas.mas = () => {
    const d = D(), I = L.informes(d), pr = (d.resultados || []).filter(r => r.estado !== 'revisado' && r.fecha && r.fecha >= L.today()).sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
    const f = (t, n, m) => '<div class="row click" data-tab="' + t + '"><div class="main"><div class="name">' + n + '</div><div class="meta">' + m + '</div></div><span class="ir" aria-hidden="true">›</span></div>';
    return '<div class="card">' + f('resultados', 'Resultados', pr ? 'Próximo: ' + esc(U.nombreDe(pr.tk)) + ', ' + U.fLarga(pr.fecha) : 'Calendario y revisiones') +
      f('valoracion', 'Valoración', Object.keys(d.fichas).length + ' fichas') + f('cribado', 'Cribado', Object.keys(d.cribado || {}).length + ' empresas cribadas') +
      f('informes', 'Informes', I ? I.lista.length + ' empresas con informes anuales' : 'Sin índice cargado') + '</div>';
  };

  /* ───── Resumen general: una línea por cada cosa que importa, con enlace a su detalle ───── */
  U.analisisGeneral = Da => {
    const d = D(), A = d.ajustes, R = Da.resumen, top = k => Da.reparto[k][0], filas = [];
    const f = (tono, t, m, tab, dest) => filas.push('<div class="row' + (tab ? ' click' : '') + '"' + (tab ? ' data-tab="' + tab + '"' : dest || '') + '><i class="pto ' + tono + '"></i><div class="main"><div class="name">' + t + '</div><div class="meta">' + m + '</div></div>' + (tab ? '<span class="ir" aria-hidden="true">›</span>' : '') + '</div>');
    const n = (x, s, p) => x + ' ' + (x === 1 ? s : p);
    if (R.refPond != null) f(R.refPond * 100 >= A.objetivo ? 'ok' : R.refPond * 100 >= A.minimo ? '' : 'warn', 'Rentabilidad esperada: ' + p1(R.refPond) + ' anual', n(Da.baratas.length, 'muy barata', 'muy baratas') + ', ' + Da.ocultas + ' en zona intermedia y ' + n(Da.caras.length, 'cara', 'caras') + '. Tu mínimo es el ' + nf(A.minimo, 0) + ' %.', 'valoracion');
    const e = top('empresa'), s = top('sector'), v = top('divisa'), exc = Da.alertas.length;
    if (e && s) f(exc ? 'bad' : 'ok', exc ? n(exc, 'límite superado', 'límites superados') : 'Dentro de tus límites', 'Mayor empresa: ' + esc(e.nombre) + ', ' + p1(e.pct) + ' (máx. ' + nf(A.lim_empresa, 0) + ' %). Mayor sector: ' + esc(s.nombre) + ', ' + p1(s.pct) + ' (máx. ' + nf(A.lim_sector, 0) + ' %).', 'cartera');
    if (v) f(v.k !== 'EUR' && v.pct > 0.75 ? 'warn' : '', 'El ' + p1(v.pct) + ' está en ' + esc(v.nombre), v.k === 'EUR' ? 'Tu divisa: sin riesgo de cambio en esa parte.' : 'Si el ' + esc(v.nombre) + ' cae un 10 % frente al euro, la cartera pierde cerca de un ' + nf(v.pct * 10, 0) + ' %.');
    const ag = U.ideasAgente().filter(x => x.dist <= 0).length, w = Da.watch.length;
    f(w || ag ? 'ok' : '', w || ag ? n(w + ag, 'idea en precio de entrada', 'ideas en precio de entrada') : 'Ninguna idea en precio de entrada', w + ' de tu watchlist y ' + ag + ' del agente.', 'ideas');
    return '<div class="sec-t"><h2>Análisis general</h2></div><div class="card">' + filas.join('') + '</div>';
  };

  /* ───── Página de una empresa ───── */
  const tono = v => { const A = D().ajustes; return v.revisar ? 'warn' : v.ref * 100 >= A.objetivo ? 'ok' : v.ref * 100 >= A.minimo ? '' : 'bad'; };
  U.nombreDe = tk => { const d = D(), p = posicionesDe(tk)[0]; return (p && p.p.empresa) || (d.fichas[tk] || {}).nombre || ((d.cribado || {})[tk] || {}).nombre || ((IDEAS && IDEAS.ideas.find(x => x.tk === tk)) || {}).nombre || tk; };
  /* Nombre para el título: sin la forma jurídica y sin gritar («ORGANIGRAM HOLDINGS INC.» → «Organigram Holdings») */
  U.nombreCorto = tk => {
    const n = U.nombreDe(tk), c = n.replace(/(?:,?\s+(?:inc|corp|corporation|co|ltd|limited|plc|llc|n\.?v|s\.?a|s\.?e|s\.?p\.?a|ag)\.?)+(?:\s*\/\w+)?$/i, '').trim() || n;
    return c !== tk && c.length > 5 && c === c.toUpperCase() ? c.toLowerCase().replace(/(^|[\s\-&.])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : c;
  };
  U.subEmpresa = tk => {
    const d = D(), po = posicionesDe(tk), pr = po[0] && L.precioPos(d, po[0].p), f = d.fichas[tk], pf = !pr && f ? L.precioFicha(d, tk) : null;
    const px = pr ? money(pr.precio, po[0].p.moneda) : pf && pf.precio > 0 ? money(pf.precio, f.divisa) : null;
    return [tk, po.length ? 'en cartera' : f && f.estado === 'watchlist' ? 'watchlist' : 'fuera de cartera', px].filter(Boolean).join(' · ');
  };
  U.navEmpresa = (tk, sec) => '<nav class="links emp-nav" aria-label="Apartados de ' + esc(tk) + '">' + U.destinos(tk).map(([g, n]) => '<button type="button" class="lk"' + (g === sec ? ' aria-current="page"' : ' data-go="' + g + '" data-tk="' + esc(tk) + '"') + '>' + n + '</button>').join('') + '</nav>';
  U.resumenEmpresa = tk => {
    const d = D(), A = d.ajustes, v = d.fichas[tk] ? L.valoracion(d, tk) : null, ok = v && isN(v.ref), po = posicionesDe(tk), W = L.pesos(d); let h = '';
    if (ok) {
      const t = tono(v), tit = v.revisar ? 'Barata, pero revísala' : t === 'ok' ? 'Barata: supera tu objetivo' : t === '' ? 'Precio justo' : 'Cara frente a su valor';
      h += '<div class="card ver" style="--t:var(--' + (t || 'ink') + ')"><h2 class="ver-t">' + tit + '</h2><p style="margin:0 0 10px">Rentabilidad esperada: <b>' + p1(v.ref) + ' anual</b> a 5 años (objetivo ' + nf(A.objetivo, 0) + ' %, mínimo ' + nf(A.minimo, 0) + ' %).' + (v.graves ? ' <span class="pill warn">datos dudosos</span>' : '') + '</p>' + U.medidor(v) +
        '<div class="tri"><div><span>Precio</span><b>' + money(v.precio, v.divisa) + '</b></div><div><span>Entrada</span><b>' + money(v.entrada, v.divisa) + '</b></div><div><span>Máximo</span><b>' + money(v.max, v.divisa) + '</b></div></div></div>';
    }
    po.forEach(({ p, i }) => {
      const r = W.filas[i] || {}, pp = L.precioPos(d, p), va = L.variacion(d, p), b = (a, n, c) => '<button class="btn ' + c + ' sm" data-a="' + a + '" data-i="' + i + '">' + n + '</button>';
      h += '<div class="sec-t"><h2>Tu posición' + (po.length > 1 ? ' <span class="mut small">' + esc(p.broker || '') + '</span>' : '') + '</h2></div><div class="card"><div class="tri"><div><span>Valor</span><b>' + eur(r.eur) + '</b></div><div><span>Ganancia</span><b class="' + cls(va) + '">' + pct(va) + '</b></div><div><span>Peso</span><b>' + (W.total && r.eur != null ? p1(r.eur / W.total) : '—') + '</b></div></div>' +
        '<p class="small mut" style="margin:10px 0">' + nf(p.cantidad, 4).replace(/,?0+$/, '') + ' acciones a ' + money(p.precio_medio_compra, p.moneda) + ' de media · ahora ' + money(pp && pp.precio, p.moneda) + ' · ' + esc([p.broker, p.sector].filter(Boolean).join(' · ')) + '</p>' + (p.notas ? '<p class="small mut">' + esc(p.notas) + '</p>' : '') +
        '<div class="tools" style="margin:0">' + b('mas', 'Comprar más', '') + b('vender', 'Vender', 'sec') + b('precio', 'Precio', 'sec') + b('editar', 'Editar', 'sec') + b('eliminar', 'Eliminar', 'sec') + '</div></div>';
    });
    const X = new Map(U.destinos(tk)), fila = (g, n, m, pill, falta) => '<div class="row' + (X.has(g) ? ' click" data-go="' + g + '" data-tk="' + esc(tk) + '"' : '"') + '><div class="main"><div class="name">' + n + '</div><div class="meta">' + m + '</div></div>' + (X.has(g) ? (pill || '') + '<span class="ir" aria-hidden="true">›</span>' : falta || '') + '</div>';
    const c = U.resumenCribado && U.resumenCribado(tk), rs = (d.resultados || []).filter(r => r.tk === tk), prox = rs.filter(r => r.estado !== 'revisado' && r.fecha && r.fecha >= L.today()).sort((a, b) => a.fecha.localeCompare(b.fecha))[0], hechas = rs.filter(r => r.estado === 'revisado').length;
    const I = L.informes(d), inf = I && I.lista.find(e => (e.tk || '').toUpperCase() === tk.toUpperCase());
    h += '<div class="sec-t"><h2>En detalle</h2></div><div class="card">' +
      fila('val', 'Valoración', ok ? 'Entrada ' + money(v.entrada, v.divisa) + ' · máximo ' + money(v.max, v.divisa) : v ? esc(v.error || (v.noSoportado ? 'tipo de empresa sin método' : 'no valorable')) : 'Sin ficha todavía', ok ? '<span class="pill ' + tono(v) + '">' + p1(v.ref) + '</span>' : '', U.encargoHtml ? '<div>' + U.encargoHtml(tk, true) + '</div>' : '') +
      fila('cri', 'Cribado', c ? 'Calidad ' + (c.calidad == null ? '—' : nf(c.calidad, 0) + ' %') + (c.provisional ? ' · provisional' : '') : 'Sin cribar', c ? '<span class="pill ' + c.tono + '">' + esc(c.veredicto.split(' · ')[0]) + '</span>' : '', '<button class="btn sec sm" data-c="nuevo" data-k="' + esc(tk) + '">Cribar</button>') +
      fila('res', 'Resultados', prox ? 'Publica el ' + U.fLarga(prox.fecha) + (prox.estimada ? ' (estimada)' : '') : hechas ? hechas + ' revisados' : 'Sin fecha anotada', '') +
      fila('inf', 'Informes', inf ? inf.documentos.length + ' informes · último ' + esc(inf.ultimo_anio || '—') : 'Sin informes descargados', '') + '</div>';
    return h;
  };
})();
