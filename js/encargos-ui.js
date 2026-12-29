/* «Pasar a valoración»: la app deja un encargo en tu Drive (mi-cartera-encargos.json), el vigilante de tu PC (herramientas/vigilante.py) baja los
   informes, sube el índice y apunta el estado (mi-cartera-encargos-estado.json). Al terminar, la app crea la ficha sola.
   La app solo escribe el archivo de encargos y el PC solo el de estado: no se pisan. */
(function () {
  const L = Logic, U = window.UI, { esc } = U, D = () => Store.get();
  const F_ENC = 'mi-cartera-encargos.json', F_EST = 'mi-cartera-encargos-estado.json', K = 'mi-cartera:encargos';
  const T = U.encTiempos = { rapido: 5000, lento: 30000 };
  let enc = [], est = { encargos: {} }, timer = null, mirando = false, desde = 0, cargado = false;
  try { const c = JSON.parse(localStorage.getItem(K) || '{}'); enc = c.enc || []; est = c.est || est; } catch (e) { }
  const guardaLocal = () => { try { localStorage.setItem(K, JSON.stringify({ enc, est })); } catch (e) { } };
  const de = tk => enc.filter(x => x.tk === tk).slice(-1)[0], estado = x => (est.encargos || {})[x.id] || { estado: 'cola' };
  const vivo = x => !x.hecho && !['error', 'confirmar'].includes(estado(x).estado);
  const mins = t => (t ? Math.round((Date.now() - Date.parse(t)) / 60000) : null);
  const TXT = { cola: 'en cola', buscando: 'buscando la empresa', descargando: 'descargando informes', cifras: 'sacando las cifras', lista: 'creando la ficha' };

  /* Trozo de pantalla de una empresa: el botón o cómo va el encargo */
  U.encargoHtml = (tk, corto) => {
    const x = de(tk), b = (txt, cls) => '<button class="btn ' + (cls || '') + ' sm" data-enc="pedir" data-k="' + esc(tk) + '">' + txt + '</button>';
    if (!x) return b('Pasar a valoración');
    const s = estado(x), m = mins(est.latido), parado = vivo(x) && s.estado === 'cola' && mins(x.pedido) >= 1 && (m == null || m > 10);
    if (x.hecho) return corto ? '<span class="pill ' + (x.falta ? 'warn' : 'ok') + '">' + (x.falta ? 'faltan cifras' : 'informes listos') + '</span>' : '<div class="alert ' + (x.falta ? 'warn' : '') + '">Informes de ' + esc(s.empresa || tk) + ' descargados el ' + esc((s.ts || '').slice(0, 10)) + '.' + (x.falta ? ' No he podido crear la ficha: faltan ' + esc(x.falta) + ', y el PC tampoco las ha encontrado en los informes. <button class="btn sm" data-enc="ia" data-k="' + esc(tk) + '">Consultar con una IA</button>' : '') + ' ' + b('Volver a bajar informes', 'sec') + '</div>';
    if (s.estado === 'error') return corto ? b('Reintentar', 'sec') + ' <span class="pill bad">falló</span>' : '<div class="alert bad"><b>El PC no ha podido con ' + esc(tk) + '.</b><br><span style="white-space:pre-line">' + esc(s.msg || '') + '</span><br>' + b('Reintentar o cambiar el símbolo', 'sec') + '</div>';
    if (s.estado === 'confirmar') return corto ? '<span class="pill warn">¿es esta empresa?</span> ' + b('Revisar', 'sec') : '<div class="alert warn">' + esc(s.msg || '') + '. ¿Es la misma empresa?<br><button class="btn sm" data-enc="confirmar" data-k="' + esc(tk) + '">Sí, es esa</button> ' + b('No, cambiar el símbolo', 'sec') + '</div>';
    if (corto) return '<span class="pill warn">' + (parado ? 'esperando al PC' : TXT[s.estado] || s.estado) + '</span>';
    return '<div class="alert warn"><b>Pasando a valoración:</b> ' + (TXT[s.estado] || esc(s.estado)) + '.' + (parado ? ' El PC no responde' + (m != null ? ' desde hace ' + (m < 120 ? m + ' min' : Math.round(m / 60) + ' h') : '') + '. Se hará cuando esté encendido y enchufado.' : '') + ' <button class="btn sec sm" data-enc="cancelar" data-k="' + esc(tk) + '">Cancelar</button></div>';
  };

  /* Lecturas y escrituras de una en una: una lectura antigua no puede tapar un encargo recién escrito */
  let turno = Promise.resolve();
  const enOrden = fn => { const p = turno.then(fn); turno = p.catch(() => { }); return p; };
  const leer = () => enOrden(leer1);
  async function leer1() {
    const [a, b] = await Promise.all([Drive.leerJson(F_ENC), Drive.leerJson(F_EST)]);
    enc = (a && a.encargos) || []; est = b && b.encargos ? b : { encargos: {} }; guardaLocal(); cargado = true;
  }
  /* Siempre se relee antes de escribir: el móvil y el PC comparten la lista */
  const escribir = fn => enOrden(async () => { await leer1(); const n = fn(enc).slice(-40); await Drive.escribirJson(F_ENC, { version: 1, encargos: n }); enc = n; guardaLocal(); });

  const aviso = m => U.dlg('<h2>Pasar a valoración</h2><p>' + esc(m) + '</p><div class="acts"><button class="btn" data-a="cerrar">Vale</button></div>');
  const simboloDe = tk => { const x = de(tk), s = ((U.simbolos && U.simbolos()) || {})[tk]; return (x && x.simbolo) || (s && s.y && s.y[0]) || tk; };
  function pedirDlg(tk) {
    if (!Drive.estado().conectado) return aviso('Conecta primero Google Drive en ⚙ Ajustes: por ahí le llega el encargo a tu PC.');
    U.dlg('<h2>Pasar ' + esc(tk) + ' a valoración</h2><p class="small">Tu PC bajará los informes anuales, sacará las cifras (también de los PDF si hace falta) y la ficha se creará sola.</p><label for="enc-s">Símbolo con su bolsa</label><input id="enc-s" autocapitalize="characters" value="' + esc(simboloDe(tk)) + '"><p class="small mut">EE. UU. sin nada detrás (AZO). Fuera, con su bolsa: .MC Madrid, .PA París, .DE Alemania, .MI Milán, .L Londres, .ST Estocolmo, .AT Atenas.</p>' +
      '<div class="acts"><button class="btn sec" data-a="cerrar">Cancelar</button><button class="btn" id="enc-ok">Pasar a valoración</button></div>', dd => {
      dd.querySelector('#enc-ok').onclick = () => { const s = U.val('enc-s').trim().toUpperCase(); if (!/^[A-Z0-9][A-Z0-9.\-]{0,14}$/.test(s)) return U.toast('Símbolo no válido'); U.cerrar(); pedir(tk, s, false); };
    });
  }
  async function pedir(tk, simbolo, confirmado) {
    const d = D(), I = L.informes(d), e = I && I.lista.find(x => x.tk === tk), nombre = (d.cribado && d.cribado[tk] && d.cribado[tk].nombre) || (d.fichas[tk] && d.fichas[tk].nombre) || tk;
    const x = { id: tk + '-' + Date.now().toString(36), tk, simbolo, nombre, pedido: new Date().toISOString() }; if (e && e.carpeta) x.carpeta = e.carpeta; if (confirmado) x.confirmado = true;
    U.toast('Enviando el encargo a tu PC…');
    try { await Drive.permiso(true); await escribir(l => l.filter(y => y.tk !== tk).concat(x)); } catch (er) { return aviso('No se ha podido dejar el encargo en Drive: ' + er.message); }
    U.toast(tk + ': encargo enviado'); U.render(); desde = Date.now(); programar();
  }

  /* El PC ha terminado: trae el índice y crea la ficha */
  async function terminar(x) {
    const tk = x.tk, s = estado(x), d0 = D(); let falta = '';
    if (s.carpeta) { d0.ajustes.alias_informes = d0.ajustes.alias_informes || {}; d0.ajustes.alias_informes[tk] = s.carpeta; }
    const r = await Drive.releerInformes(); if (!r.ok) throw new Error(r.msg || 'no se pudo leer el índice');
    const d = D(), I = L.informes(d), e = I && I.lista.find(y => y.carpeta === s.carpeta), hay = d.fichas[tk]; let msg;
    if (hay) msg = tk + ': informes al día; tu ficha no se ha tocado';
    else {
      const f = e && DatosWeb.aFichaInformes(e, new Date().toISOString().slice(0, 10), L.divisaCotizacion(d, tk));
      if (!f) { falta = (e ? DatosWeb.faltanInformes(e) : ['las cifras']).join(', '); msg = tk + ': informes listos, pero faltan cifras para la ficha'; }
      else { f.ticker = tk; f.estado = 'watchlist'; const c = (d.cribado || {})[tk]; if (c && c.nombre) f.nombre = c.nombre; d.fichas[tk] = f; msg = tk + ': ficha creada en Valoración'; }
    }
    Store.save();
    await escribir(l => l.map(y => (y.id === x.id ? Object.assign({}, y, { hecho: new Date().toISOString(), falta: falta || undefined }) : y)));
    U.render(); U.toast(msg);
  }
  async function mirar() {
    if (mirando || document.hidden) return; mirando = true;
    try {
      if (!Drive.estado().conectado || !Drive.tienePermiso()) return;
      const antes = JSON.stringify([enc, est.encargos]); await leer();
      for (const x of enc.filter(y => estado(y).estado === 'lista' && (!y.hecho || (y.falta && Date.parse(estado(y).ts) > Date.parse(y.hecho) && !D().fichas[y.tk])))) await terminar(x);
      if (JSON.stringify([enc, est.encargos]) !== antes && !document.querySelector('#dlg[open]')) U.render();
    } catch (e) { console.warn('encargos:', e.message); } finally { mirando = false; programar(); }
  }
  /* Solo pregunta a Drive si hay algo en marcha (o la primera vez): cada 5 s al principio y luego más despacio */
  function programar() { clearTimeout(timer); if (cargado && !enc.some(vivo)) return; timer = setTimeout(mirar, Date.now() - desde < 6e5 ? T.rapido : T.lento); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { cargado = false; programar(); } });
  U.clicks.push(ev => {
    const t = ev.target.closest('[data-enc]'); if (!t) return false; const tk = t.dataset.k, a = t.dataset.enc, x = de(tk);
    if (a === 'ia') { const e = (L.informes(D()) || { lista: [] }).lista.find(y => y.tk === tk); if (e) U.completarIA(e); else aviso('No encuentro la carpeta de informes de ' + tk + '.'); }
    else if (a === 'pedir') pedirDlg(tk); else if (a === 'confirmar' && x) pedir(tk, x.simbolo, true);
    else if (a === 'cancelar') Drive.permiso(true).then(() => escribir(l => l.filter(y => y.tk !== tk))).then(() => { U.render(); U.toast('Encargo cancelado'); }).catch(e => U.toast('No se pudo cancelar: ' + e.message));
    return true;
  });
  desde = Date.now(); programar();
})();
