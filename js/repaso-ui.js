/* Lanza el repaso de lo que falta (repaso.js) cada vez que cambia algún dato: llega el índice del PC o una corrección, se crea o edita una ficha, se bajan los datos
   de Drive… Sin reloj: si no cambia nada, no hace nada. Lo que rellena no cuenta como edición tuya (cada dispositivo llega a lo mismo por su cuenta). */
(function () {
  const U = window.UI, K = 'mi-cartera:repaso'; let t = null, enMarcha = false, sec = {}, resumen = null;
  const T = U.repasoTiempos = { espera: 1200 };
  const pedir = async u => { try { const r = await fetch(u, { cache: 'no-cache' }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const archivo = tk => 'datos/' + tk.replace(/[^A-Z0-9]/g, '_') + '.json';
  /* Firma de todo lo que puede cambiar el resultado: casillas vacías, índice del PC y correcciones pendientes */
  function firma(d) {
    const c = ((d.informes || {}).correcciones || []).map(x => x.id).filter(x => (d.ajustes.parches || []).indexOf(x) < 0);
    return JSON.stringify([(d.informes || {}).generado || '', c, d.ajustes.alias_informes || {}, Object.keys(d.fichas).map(k => [k, d.fichas[k].divisa, Repaso.huecos(d.fichas[k])]), (resumen || {}).generado || '']);
  }
  const ultima = () => { try { return localStorage.getItem(K) || ''; } catch (e) { return ''; } };
  const ocupado = () => { const a = document.activeElement; return !!document.querySelector('#dlg[open], #toast.on button') || !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
  async function repasar() {
    if (enMarcha) return; if (ocupado()) return programar(3000);   // no se toca nada mientras estás escribiendo ni mientras se puede pulsar «Deshacer»
    enMarcha = true;
    try {
      if (!resumen) { resumen = await pedir('datos/resumen.json') || { sin: 1 }; }
      if (firma(Store.get()) === ultima()) return;
      const d0 = Store.get(), faltan = Object.keys(d0.fichas).filter(k => Object.keys(Repaso.huecos(d0.fichas[k])).length && ((resumen.empresas || {})[k]) && !(k in sec));
      for (let i = 0; i < faltan.length; i += 6) await Promise.all(faltan.slice(i, i + 6).map(async k => { const j = await pedir(archivo(k)); if (j) sec[k] = j; }));
      if (ocupado()) return programar(3000);
      const d = Store.get(), r = Repaso.todo(d, sec);
      try { localStorage.setItem(K, firma(d)); } catch (e) { }
      if (!r.casillas && !r.correcciones.length) return;
      Store.save(true); U.render();
      const n = Object.keys(r.fichas).length; U.toast([r.casillas ? r.casillas + ' cifras que faltaban, completadas en ' + n + (n === 1 ? ' empresa' : ' empresas') : '', r.correcciones.length ? r.correcciones.length + (r.correcciones.length === 1 ? ' dato corregido' : ' datos corregidos') : ''].filter(Boolean).join(' · '));
    } catch (e) { console.warn('repaso:', e.message); } finally { enMarcha = false; }
  }
  function programar(ms) { clearTimeout(t); t = setTimeout(repasar, ms || T.espera); }
  Store.onToque(() => programar()); programar();
})();
