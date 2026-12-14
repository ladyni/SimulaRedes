/* Interfaz de los tres módulos.
   El estudiante configura, predice y recién entonces simula. La simulación ya
   está resuelta cuando empieza la animación: el cursor solo recorre el tiempo. */

(function () {
  'use strict';

  const N = window.NetEd;
  const $ = sel => document.querySelector(sel);
  /* El bloque de predicción queda armado, pero no se usa hasta desbloquearlo. */
  const PREGUNTAS_BLOQUEADAS = true;
  const reducido = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const estado = {
    modulo: 1,
    escenario: 'tcp',
    params: null,
    prediccion: {},
    sim: null,
    cursor: 0,
    playing: false,
    velocidad: 0.4,
    esperaHasta: 0,
    reanudar: 0,
    epoca: 0,
    seleccion: null,
    manual: false,
    aciertos: 0,
    intentos: 0
  };

  function modulo() { return N.MODULOS.find(m => m.id === estado.modulo); }
  function escenario() { return modulo().escenarios.find(e => e.id === estado.escenario); }

  function crear(tag, clase, texto) {
    const el = document.createElement(tag);
    if (clase) el.className = clase;
    if (texto !== undefined) el.textContent = texto;
    return el;
  }

  function conFoco(fn) {
    const id = document.activeElement && document.activeElement.id;
    fn();
    if (id) {
      const el = document.getElementById(id);
      if (el) el.focus();
    }
  }

  function clonarParams(esc) {
    return JSON.parse(JSON.stringify(esc.params));
  }

  /* ---------- armado de la pantalla ---------- */

  function render() {
    const esc = escenario();
    $('#antetitulo').textContent = `Módulo ${estado.modulo} · ${modulo().titulo}`;
    $('#titulo').textContent = esc.nombre;
    $('#objetivo').textContent = esc.objetivo;
    renderNav();
    renderEscenarios();
    renderControles();
    renderPreguntas();
    renderCodigo();
    renderVeredicto();
    renderLimites();
    renderEnCurso();
    $('#marcador').textContent = estado.intentos
      ? `Aciertos: ${estado.aciertos} de ${estado.intentos}.`
      : '';
  }

  function renderNav() {
    const nav = $('#nav');
    nav.innerHTML = '';
    N.MODULOS.forEach(m => {
      const btn = crear('button', 'nav-link', `Módulo ${m.id} · ${m.titulo}`);
      btn.type = 'button';
      btn.id = 'nav-' + m.id;
      if (m.id === estado.modulo) btn.setAttribute('aria-current', 'page');
      btn.classList.toggle('activo', m.id === estado.modulo);
      btn.addEventListener('click', () => cambiarEscenario(m.id, m.escenarios[0].id));
      nav.appendChild(btn);
    });
  }

  function renderEscenarios() {
    const cont = $('#escenarios');
    const lista = modulo().escenarios;
    cont.hidden = lista.length < 2;
    cont.innerHTML = '';
    lista.forEach(e => {
      const btn = crear('button', null, e.nombre);
      btn.type = 'button';
      btn.id = 'esc-' + e.id;
      btn.setAttribute('aria-pressed', String(e.id === estado.escenario));
      btn.addEventListener('click', () => cambiarEscenario(estado.modulo, e.id));
      cont.appendChild(btn);
    });
  }

  function renderControles() {
    const cont = $('#controles');
    cont.innerHTML = '';
    escenario().controles.forEach(control => {
      const cantidad = control.repetir ? estado.params[control.repetir] : 1;
      for (let i = 0; i < cantidad; i++) {
        const etiqueta = crear('label', null, control.repetir ? `${control.etiqueta}, mensaje ${i + 1}` : control.etiqueta);
        const sel = crear('select');
        sel.id = 'ctrl-' + control.id + (control.repetir ? '-' + i : '');
        const actual = control.repetir ? estado.params[control.id][i] : estado.params[control.id];
        control.opciones.forEach((op, indice) => {
          const o = crear('option', null, op.etiqueta);
          o.selected = op.valor === actual;
          o.dataset.indice = indice;
          sel.appendChild(o);
        });
        sel.addEventListener('change', () => {
          const valor = control.opciones[sel.selectedIndex].valor;
          if (control.repetir) estado.params[control.id][i] = valor;
          else estado.params[control.id] = valor;
          if (control.repetir) estado.params[control.id].length = estado.params[control.repetir];
          else if (control.id === 'mensajes') ajustarLista();
          cambioParams();
        });
        etiqueta.appendChild(sel);
        cont.appendChild(etiqueta);
      }
    });
  }

  /* La lista de pérdidas tiene una entrada por mensaje enviado. */
  function ajustarLista() {
    const lista = estado.params.perdidas;
    while (lista.length < estado.params.mensajes) lista.push('ninguna');
    lista.length = estado.params.mensajes;
  }

  function renderPreguntas() {
    const cont = $('#preguntas');
    cont.innerHTML = '';
    cont.classList.toggle('bloqueado', PREGUNTAS_BLOQUEADAS);
    cont.inert = PREGUNTAS_BLOQUEADAS;
    $('#insignia-prediccion').hidden = !PREGUNTAS_BLOQUEADAS;
    $('#bloqueo-nota').hidden = !PREGUNTAS_BLOQUEADAS;
    escenario().preguntas(estado.params).forEach(pregunta => {
      const campo = crear('fieldset', 'pregunta');
      campo.appendChild(crear('legend', null, pregunta.texto));
      const chips = crear('div', 'chips');
      pregunta.opciones.forEach((op, i) => {
        const btn = crear('button', 'chip', op.etiqueta);
        btn.type = 'button';
        btn.id = `q-${pregunta.id}-${i}`;
        btn.disabled = PREGUNTAS_BLOQUEADAS;
        btn.setAttribute('aria-pressed', String(estado.prediccion[pregunta.id] === op.valor));
        btn.addEventListener('click', () => {
          estado.prediccion[pregunta.id] = op.valor;
          conFoco(() => { renderPreguntas(); actualizarBoton(); });
        });
        chips.appendChild(btn);
      });
      campo.appendChild(chips);
      cont.appendChild(campo);
    });
    actualizarBoton();
  }

  function prediccionCompleta() {
    return escenario().preguntas(estado.params).every(p => estado.prediccion[p.id] !== undefined);
  }

  function actualizarBoton() {
    const boton = $('#btn-simular');
    boton.disabled = PREGUNTAS_BLOQUEADAS ? false : !prediccionCompleta();
    boton.textContent = estado.sim ? 'Simular de nuevo' : 'Simular';
  }

  function renderCodigo() {
    const panel = $('#panel-codigo');
    const codigo = escenario().codigo ? escenario().codigo(estado.params) : null;
    panel.hidden = !codigo;
    const cont = $('#descargas');
    cont.innerHTML = '';
    if (!codigo) return;
    ['cliente', 'servidor'].forEach(lado => {
      const lineas = codigo[lado];
      const nombre = nombreArchivo(lineas, lado);
      const btn = crear('button', 'btn btn-chico', 'Descargar ' + nombre);
      btn.type = 'button';
      btn.addEventListener('click', () => descargar(nombre, lineas.map(l => l.texto).join('\n') + '\n'));
      cont.appendChild(btn);
    });
  }

  function nombreArchivo(lineas, lado) {
    const primera = lineas[0] && lineas[0].texto;
    const hallado = primera && primera.match(/([\w.-]+\.py)/);
    return hallado ? hallado[1] : (lado === 'cliente' ? 'cliente.py' : 'servidor.py');
  }

  function descargar(nombre, texto) {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/x-python' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function renderVeredicto() {
    const panel = $('#panel-veredicto');
    panel.hidden = PREGUNTAS_BLOQUEADAS || !estado.sim;
    panel.innerHTML = '';
    if (panel.hidden) return;
    const correctas = escenario().respuestas(estado.sim);
    const preguntas = escenario().preguntas(estado.params);
    const todoBien = preguntas.every(p => estado.prediccion[p.id] === correctas[p.id]);

    const caja = crear('div', 'veredicto ' + (todoBien ? 'acierto' : 'fallo'));
    caja.appendChild(crear('p', 'veredicto-titulo', todoBien ? 'Acertaste todo.' : 'No del todo.'));
    const lista = crear('ul', 'veredicto-lista');
    preguntas.forEach(p => {
      const ok = estado.prediccion[p.id] === correctas[p.id];
      const elegida = p.opciones.find(o => o.valor === estado.prediccion[p.id]);
      const real = p.opciones.find(o => o.valor === correctas[p.id]);
      const li = crear('li', ok ? 'acierto' : 'fallo');
      li.appendChild(crear('span', 'marca', ok ? '✓' : '✗'));
      li.appendChild(crear('span', null, `${p.texto} Respondiste ${elegida.etiqueta}; ${ok ? 'correcto' : 'era ' + real.etiqueta}.`));
      lista.appendChild(li);
    });
    caja.appendChild(lista);
    panel.appendChild(caja);
    panel.appendChild(crear('p', 'comentario', estado.sim.resultado.comentario));
  }

  function renderLimites() {
    const cont = $('#limites');
    cont.innerHTML = '';
    escenario().limites.forEach(texto => cont.appendChild(crear('p', 'limite', texto)));
  }

  /* ---------- lo que depende del cursor ---------- */

  function viajesDe() {
    return estado.sim ? estado.sim.viajes.filter(v => v.clase !== 'arp' && v.clase !== 'icmp') : [];
  }

  function destinoDe(viaje) {
    return viaje.hacia || viaje.saltos[viaje.saltos.length - 1].hacia;
  }

  function saltoVisible(viaje) {
    return viaje.saltos.find(s => estado.cursor >= s.t0 && estado.cursor <= s.t1)
      || viaje.saltos.filter(s => s.t1 <= estado.cursor).pop()
      || viaje.saltos[0];
  }

  function viajeVisible() {
    if (!estado.sim) return null;
    const viajes = viajesDe();
    if (estado.manual) return viajes.find(v => v.id === estado.seleccion) || null;
    const enVuelo = viajes.find(v => v.saltos.some(s => estado.cursor >= s.t0 && estado.cursor <= s.t1));
    if (enVuelo) return enVuelo;
    const pasados = viajes.filter(v => v.tCreado <= estado.cursor);
    return pasados.length ? pasados[pasados.length - 1] : null;
  }

  function cambioDeTtl(viaje, salto) {
    const indice = viaje.saltos.indexOf(salto);
    if (indice <= 0) return null;
    const anterior = viaje.saltos[indice - 1].capas[1];
    const actual = salto.capas[1];
    if (!anterior || !actual || anterior.protocolo !== 'IPv4' || actual.ttl === anterior.ttl) return null;
    return { antes: anterior.ttl, ahora: actual.ttl };
  }

  function narrar(viaje) {
    const salto = saltoVisible(viaje);
    const indice = viaje.saltos.indexOf(salto);
    const desde = N.NODOS[salto.desde].nombre;
    const hacia = N.NODOS[salto.hacia].nombre;
    const nombre = viaje.etiqueta;
    const vuelve = destinoDe(viaje) === 'cliente';
    if (salto.perdido && estado.cursor >= salto.t1) {
      return `${nombre} se pierde entre ${desde} y ${hacia}. No sigue y no vuelve.`;
    }
    if (indice === viaje.saltos.length - 1 && estado.cursor >= salto.t1 && viaje.entregado) {
      return vuelve ? `${nombre} vuelve y llega a ${hacia}.` : `${nombre} llega a ${hacia}.`;
    }
    if (estado.cursor >= salto.t1) return `${nombre} llega a ${hacia}.`;
    if (indice === 0) {
      return vuelve
        ? `${nombre} vuelve: sale de ${desde} hacia ${hacia}.`
        : `${nombre} sale de ${desde} hacia ${hacia}.`;
    }
    const ttl = cambioDeTtl(viaje, salto);
    const base = `${desde} reenvía ${nombre} hacia ${hacia}.`;
    return ttl ? `${base} TTL ${ttl.antes} → ${ttl.ahora}.` : base;
  }

  function renderEnCurso() {
    const sim = estado.sim;
    const viaje = viajeVisible();
    Escenario.pintarPaquetes(sim, estado.cursor, estado.seleccion, (id, t) => elegir(id, t));
    pintarRecorrido(viaje);
    renderDetalle(viaje);
    $('#ahora').textContent = viaje ? narrar(viaje)
      : (sim ? 'La simulación está por empezar.' : 'Configura el caso y pulsa Simular.');
    const scrub = $('#scrub');
    scrub.max = sim ? sim.tFin : 0;
    scrub.value = estado.cursor;
    scrub.disabled = !sim;
    $('#btn-play').textContent = estado.playing ? 'Pausa' : 'Reproducir';
    $('#btn-play').disabled = !sim;
    $('#btn-atras').disabled = !sim;
    $('#btn-adelante').disabled = !sim;
  }

  function pintarRecorrido(actual) {
    const lista = $('#diagrama');
    lista.innerHTML = '';
    if (!estado.sim) {
      lista.appendChild(crear('li', 'vacio', 'El recorrido aparece al simular.'));
      return;
    }
    const hechos = viajesDe().filter(v => v.tFin <= estado.cursor && (!actual || v.id !== actual.id));
    if (hechos.length) {
      const ultimos = hechos.slice(-4).map(v => v.etiqueta + (v.perdido ? ' (perdido)' : ''));
      const texto = hechos.length > 4
        ? `Ya viajaron ${hechos.length}. Los últimos: ${ultimos.join(', ')}.`
        : `Ya viajaron: ${ultimos.join(', ')}.`;
      lista.appendChild(crear('li', 'hechos', texto));
    }
    if (!actual) return;
    const destino = destinoDe(actual);
    const titulo = crear('li', 'viaje-actual');
    const sentido = destino === 'cliente' ? 'vuelve al cliente' : `va hacia ${N.NODOS[destino].nombre}`;
    titulo.appendChild(crear('span', 'etiq', actual.etiqueta));
    titulo.appendChild(crear('span', 'sentido', '· ' + sentido));
    titulo.setAttribute('aria-label', `${actual.etiqueta}, ${sentido}`);
    lista.appendChild(titulo);
    actual.saltos.forEach((salto, i) => {
      const li = crear('li', 'paso');
      const clase = estado.cursor < salto.t0 ? 'pendiente' : estado.cursor <= salto.t1 ? 'en-curso' : 'hecho';
      li.classList.add(clase);
      const ruta = `${N.NODOS[salto.desde].nombre} → ${N.NODOS[salto.hacia].nombre}`;
      li.setAttribute('aria-label', `Paso ${i + 1}: ${ruta}`);
      li.appendChild(crear('span', 'marca-paso', clase === 'hecho' ? '✓' : String(i + 1)));
      li.appendChild(crear('span', null, ruta));
      if (salto.perdido && estado.cursor >= salto.t1) li.appendChild(crear('span', 'tag', 'perdido'));
      li.addEventListener('click', () => elegir(actual.id, salto.t0));
      lista.appendChild(li);
    });
  }

  function renderDetalle(viaje) {
    const cont = $('#detalle');
    cont.innerHTML = '';
    if (!viaje) {
      cont.appendChild(crear('p', 'nota', 'Al simular, acá se ve qué lleva el paquete que está viajando.'));
      return;
    }
    const salto = saltoVisible(viaje);
    const encabezado = crear('div', 'detalle-encabezado');
    encabezado.appendChild(crear('h3', null, viaje.etiqueta));
    encabezado.appendChild(crear('p', 'nota', `${N.NODOS[salto.desde].nombre} → ${N.NODOS[salto.hacia].nombre}`));
    cont.appendChild(encabezado);
    if (viaje.resumen) cont.appendChild(crear('p', null, viaje.resumen));
    if (viaje.aplicacion) cont.appendChild(crear('p', 'nota', viaje.aplicacion.resumen));
    const ttl = cambioDeTtl(viaje, salto);
    if (ttl) {
      cont.appendChild(crear('p', 'cambio-salto', `El router resta 1 al TTL: ${ttl.antes} → ${ttl.ahora}.`));
    }
    if (salto.perdido && estado.cursor >= salto.t1) {
      cont.appendChild(crear('p', 'nota', 'Este paquete no llega a destino.'));
    }
  }

  /* ---------- reproducción ---------- */

  function eventos() {
    const tiempos = new Set();
    estado.sim.notas.filter(n => n.tipo !== 'arp').forEach(n => tiempos.add(n.t));
    viajesDe().forEach(v => v.saltos.forEach(s => { tiempos.add(s.t0); tiempos.add(Math.ceil(s.t1)); }));
    return [...tiempos].sort((a, b) => a - b);
  }

  function saltarHueco() {
    const enVuelo = viajesDe().some(v => v.saltos.some(s => estado.cursor >= s.t0 && estado.cursor <= s.t1));
    if (enVuelo) return;
    const proximo = eventos().find(t => t > estado.cursor + 1);
    if (proximo && proximo - estado.cursor > 1500) estado.cursor = proximo;
  }

  /* La próxima llegada a un equipo, para frenar ahí y que se vea el salto. */
  function proximaLlegada() {
    let mejor = null;
    viajesDe().forEach(v => v.saltos.forEach(s => {
      if (s.t1 > estado.cursor + 0.05 && (mejor === null || s.t1 < mejor)) mejor = s.t1;
    }));
    return mejor;
  }

  function cortarPausa() {
    estado.epoca += 1;
    estado.esperaHasta = 0;
    if (estado.reanudar) {
      clearTimeout(estado.reanudar);
      estado.reanudar = 0;
    }
  }

  let instantePrevio = null;
  function cuadro(ahora) {
    if (!estado.playing) { instantePrevio = null; return; }
    if (instantePrevio !== null) {
      const dt = Math.min(40, ahora - instantePrevio);
      const siguiente = estado.cursor + dt * estado.velocidad;
      const didactico = estado.velocidad <= 0.5;
      const llegada = didactico ? proximaLlegada() : null;
      if (llegada !== null && estado.cursor < llegada && siguiente >= llegada) {
        estado.cursor = Math.min(estado.sim.tFin, llegada);
        instantePrevio = null;
        renderEnCurso();
        if (estado.cursor >= estado.sim.tFin) {
          estado.playing = false;
          return;
        }
        const epoca = ++estado.epoca;
        estado.reanudar = setTimeout(() => {
          if (epoca !== estado.epoca || !estado.playing) return;
          instantePrevio = null;
          requestAnimationFrame(cuadro);
        }, 700);
        return;
      }
      estado.cursor = Math.min(estado.sim.tFin, siguiente);
      saltarHueco();
    }
    instantePrevio = ahora;
    if (estado.cursor >= estado.sim.tFin) estado.playing = false;
    renderEnCurso();
    if (estado.playing) requestAnimationFrame(cuadro);
  }

  function alternar() {
    if (!estado.sim) return;
    cortarPausa();
    if (!estado.playing && estado.cursor >= estado.sim.tFin) estado.cursor = 0;
    estado.playing = !estado.playing;
    if (estado.playing) requestAnimationFrame(cuadro);
    else renderEnCurso();
  }

  function paso(direccion) {
    if (!estado.sim) return;
    estado.playing = false;
    cortarPausa();
    const lista = eventos();
    const destino = direccion > 0
      ? lista.find(t => t > estado.cursor + 1)
      : lista.filter(t => t < estado.cursor - 1).pop();
    estado.cursor = destino === undefined ? (direccion > 0 ? estado.sim.tFin : 0) : destino;
    renderEnCurso();
  }

  function elegir(viajeId, t) {
    estado.playing = false;
    cortarPausa();
    estado.manual = viajeId != null;
    estado.seleccion = viajeId || null;
    estado.cursor = t;
    renderEnCurso();
  }

  /* ---------- acciones ---------- */

  function cambiarEscenario(moduloId, escenarioId) {
    estado.playing = false;
    estado.modulo = moduloId;
    estado.escenario = escenarioId;
    estado.params = clonarParams(escenario());
    cambioParams();
  }

  function cambioParams() {
    estado.playing = false;
    cortarPausa();
    estado.sim = null;
    estado.prediccion = {};
    estado.cursor = 0;
    estado.seleccion = null;
    estado.manual = false;
    conFoco(render);
  }

  function simular() {
    if (!PREGUNTAS_BLOQUEADAS && !prediccionCompleta()) return;
    estado.playing = false;
    cortarPausa();
    estado.sim = escenario().simular(estado.params);
    estado.cursor = reducido ? estado.sim.tFin : 0;
    estado.seleccion = null;
    estado.manual = false;

    if (!PREGUNTAS_BLOQUEADAS) {
      const correctas = escenario().respuestas(estado.sim);
      const preguntas = escenario().preguntas(estado.params);
      estado.intentos += 1;
      if (preguntas.every(p => estado.prediccion[p.id] === correctas[p.id])) estado.aciertos += 1;
    }

    render();
    if (!reducido) { estado.playing = true; requestAnimationFrame(cuadro); }
  }

  function enlace() {
    const url = location.origin + location.pathname
      + `?m=${estado.modulo}&e=${estado.escenario}&p=` + encodeURIComponent(JSON.stringify(estado.params));
    const ayuda = $('#ayuda-enlace');
    navigator.clipboard.writeText(url).then(
      () => { ayuda.textContent = 'Enlace copiado.'; },
      () => { ayuda.textContent = url; }
    );
  }

  function restaurar() {
    const q = new URLSearchParams(location.search);
    const mod = N.MODULOS.find(m => String(m.id) === q.get('m'));
    const esc = mod && mod.escenarios.find(e => e.id === q.get('e'));
    if (!esc) {
      estado.params = clonarParams(escenario());
      return;
    }
    estado.modulo = mod.id;
    estado.escenario = esc.id;
    const params = clonarParams(esc);
    let guardados = {};
    try { guardados = JSON.parse(q.get('p') || '{}'); } catch (e) { guardados = {}; }
    esc.controles.forEach(control => {
      const valor = guardados[control.id];
      if (control.repetir && Array.isArray(valor)) {
        params[control.id] = valor.map(v => control.opciones.some(o => o.valor === v) ? v : control.opciones[0].valor);
      } else if (control.opciones.some(o => o.valor === valor)) {
        params[control.id] = valor;
      }
    });
    estado.params = params;
    if (params.perdidas) ajustarLista();
  }

  /* ---------- eventos ---------- */

  $('#btn-simular').addEventListener('click', simular);
  $('#btn-play').addEventListener('click', alternar);
  $('#btn-atras').addEventListener('click', () => paso(-1));
  $('#btn-adelante').addEventListener('click', () => paso(1));
  $('#btn-enlace').addEventListener('click', enlace);
  $('#velocidad').addEventListener('change', e => { estado.velocidad = Number(e.target.value); });
  $('#scrub').addEventListener('input', e => {
    if (!estado.sim) return;
    estado.playing = false;
    cortarPausa();
    estado.cursor = Number(e.target.value);
    renderEnCurso();
  });

  document.addEventListener('keydown', e => {
    const etiqueta = document.activeElement && document.activeElement.tagName;
    if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(etiqueta)) return;
    if (e.key === ' ') { e.preventDefault(); alternar(); }
    if (e.key === 'ArrowRight') paso(1);
    if (e.key === 'ArrowLeft') paso(-1);
  });

  /* Con las preguntas activas, el panel de predicción arranca abierto. */
  $('#panel-prediccion').open = !PREGUNTAS_BLOQUEADAS;

  restaurar();
  Escenario.dibujarRed();
  render();
})();
