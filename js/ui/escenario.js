/* La red dibujada: cinco equipos, cuatro enlaces y los paquetes que viajan.
   Solo dibuja. El estado de la simulación lo maneja app.js. */

(function () {
  'use strict';

  const SVG = 'http://www.w3.org/2000/svg';
  const N = window.NetEd;
  const svg = document.getElementById('red');

  const CAJAS = {
    cliente: { x: 30, y: 175, w: 150, h: 78 },
    r1: { x: 285, y: 180, w: 130, h: 68 },
    r2: { x: 545, y: 180, w: 130, h: 68 },
    servidor: { x: 790, y: 55, w: 150, h: 78 },
    dns: { x: 790, y: 295, w: 150, h: 78 }
  };

  function crear(tag, attrs, padre) {
    const el = document.createElementNS(SVG, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    (padre || svg).appendChild(el);
    return el;
  }

  function texto(x, y, contenido, clase, padre) {
    const t = crear('text', { x, y, class: clase, 'text-anchor': 'middle' }, padre);
    t.textContent = contenido;
    return t;
  }

  /* Punto donde la línea hacia `otro` sale de la caja. */
  function borde(caja, otro) {
    const cx = caja.x + caja.w / 2;
    const cy = caja.y + caja.h / 2;
    const dx = otro.x + otro.w / 2 - cx;
    const dy = otro.y + otro.h / 2 - cy;
    const tx = dx === 0 ? Infinity : Math.abs(caja.w / 2 / dx);
    const ty = dy === 0 ? Infinity : Math.abs(caja.h / 2 / dy);
    const t = Math.min(tx, ty);
    return { x: cx + dx * t, y: cy + dy * t };
  }

  function extremos(enlace, desde) {
    const a = CAJAS[enlace.a];
    const b = CAJAS[enlace.b];
    const ida = desde === enlace.a;
    return ida ? [borde(a, b), borde(b, a)] : [borde(b, a), borde(a, b)];
  }

  function centro(id) {
    const caja = CAJAS[id];
    return { x: caja.x + caja.w / 2, y: caja.y + caja.h / 2 };
  }

  /* El socket es la puerta del programa. Solo los equipos con una aplicación lo tienen. */
  function dibujarSocket(id, caja) {
    if (N.NODOS[id].tipo === 'router') return;
    const enlace = N.ENLACES.find(e => e.a === id || e.b === id);
    const otro = enlace.a === id ? enlace.b : enlace.a;
    const puerta = borde(caja, CAJAS[otro]);
    const c = centro(id);
    const dx = puerta.x - c.x;
    const dy = puerta.y - c.y;
    const largo = Math.hypot(dx, dy) || 1;
    const ux = dx / largo;
    const uy = dy / largo;
    const hx = puerta.x - ux * 7;
    const hy = puerta.y - uy * 2;
    const g = crear('g', { class: 'socket', 'data-socket': id });
    crear('rect', {
      x: hx - 9, y: hy - 11, width: 18, height: 22, rx: 3, class: 'socket-puerta'
    }, g);
    texto(puerta.x - ux * 28, caja.y + caja.h + 14, 'socket', 'socket-nombre', g);
  }

  /* Leyenda flotante que explica, al pasar el mouse o con el teclado,
     qué hace cada equipo de la red. */
  let leyenda = null;
  function asegurarLeyenda() {
    if (leyenda) return leyenda;
    leyenda = document.createElement('div');
    leyenda.className = 'nodo-leyenda';
    leyenda.setAttribute('role', 'tooltip');
    leyenda.hidden = true;
    document.body.appendChild(leyenda);
    return leyenda;
  }

  function mostrarLeyenda(g, nodo) {
    const caja = asegurarLeyenda();
    caja.innerHTML = '';
    const titulo = document.createElement('strong');
    titulo.textContent = nodo.nombre;
    const cuerpo = document.createElement('span');
    cuerpo.textContent = nodo.descripcion;
    caja.appendChild(titulo);
    caja.appendChild(cuerpo);
    caja.hidden = false;

    const r = g.getBoundingClientRect();
    const t = caja.getBoundingClientRect();
    let left = r.left + r.width / 2 - t.width / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8));
    let top = r.top - t.height - 10;
    if (top < 8) top = r.bottom + 10;
    caja.style.left = Math.round(left) + 'px';
    caja.style.top = Math.round(top) + 'px';
  }

  function ocultarLeyenda() {
    if (leyenda) leyenda.hidden = true;
  }

  function conectarLeyenda(g, nodo) {
    g.addEventListener('mouseenter', () => mostrarLeyenda(g, nodo));
    g.addEventListener('mouseleave', ocultarLeyenda);
    g.addEventListener('focus', () => mostrarLeyenda(g, nodo));
    g.addEventListener('blur', ocultarLeyenda);
  }

  function dibujarRed() {
    const enlaces = crear('g', { id: 'enlaces' });
    N.ENLACES.forEach(e => {
      const [p, q] = extremos(e, e.a);
      crear('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: 'cable', 'data-enlace': e.id }, enlaces);
      crear('line', { x1: p.x, y1: p.y, x2: q.x, y2: q.y, class: 'enlace', 'data-enlace': e.id }, enlaces);
      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      const largo = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      let nx = -(q.y - p.y) / largo;
      let ny = (q.x - p.x) / largo;
      if (ny < 0) { nx = -nx; ny = -ny; }
      texto(mx + nx * 36, my + ny * 36, e.id, 'enlace-nombre', enlaces);
    });

    Object.entries(CAJAS).forEach(([id, caja]) => {
      const nodo = N.NODOS[id];
      const g = crear('g', {
        class: 'nodo nodo-' + nodo.tipo, 'data-nodo': id,
        tabindex: '0', role: 'img',
        'aria-label': nodo.descripcion ? `${nodo.nombre}: ${nodo.descripcion}` : nodo.nombre
      });
      crear('rect', { x: caja.x, y: caja.y, width: caja.w, height: caja.h, rx: 8, class: 'nodo-cuerpo' }, g);
      texto(caja.x + caja.w / 2, caja.y + 22, nodo.nombre, 'nodo-nombre', g);
      nodo.interfaces.forEach((interfaz, i) => {
        texto(caja.x + caja.w / 2, caja.y + 40 + i * 15, interfaz.ip, 'nodo-ip', g);
      });
      if (nodo.descripcion) conectarLeyenda(g, nodo);
      dibujarSocket(id, caja);
    });

    crear('g', { id: 'paquetes' });
  }

  /* Dónde está la caja: sobre el cable, o ya apoyada en el equipo. */
  function presentar(viaje, t) {
    const saltos = viaje.saltos;
    for (let i = 0; i < saltos.length; i++) {
      const salto = saltos[i];
      if (t < salto.t0) continue;
      const ultimo = i === saltos.length - 1;
      const primero = i === 0;
      if (t <= salto.t1) {
        const fraccion = salto.perdido && t >= salto.t1 ? 0.5 : Math.min(1, (t - salto.t0) / (salto.t1 - salto.t0));
        const enEquipo = fraccion >= 1 && !salto.perdido;
        return { salto, fraccion, enEquipo, ultimo, sale: primero && !enEquipo && !salto.perdido && fraccion < 0.28 };
      }
      if (salto.perdido) return { salto, fraccion: 0.5, enEquipo: false, ultimo: true, sale: false };
      const siguiente = saltos[i + 1];
      if ((!siguiente || t < siguiente.t0) && t <= viaje.tFin) {
        return { salto, fraccion: 1, enEquipo: true, ultimo, sale: false };
      }
    }
    return null;
  }

  function dibujarCaja(g, etiqueta, haciaX, haciaY, desdeX, desdeY) {
    const ancho = Math.max(58, etiqueta.length * 6.4 + 20);
    const alto = 30;
    crear('rect', { x: -ancho / 2 + 2, y: -alto / 2 + 3, width: ancho, height: alto, rx: 4, class: 'caja-sombra' }, g);
    crear('rect', { x: -ancho / 2, y: -alto / 2, width: ancho, height: alto, rx: 4, class: 'caja-carton' }, g);
    crear('rect', { x: -5, y: -alto / 2, width: 10, height: alto, class: 'caja-cinta' }, g);
    crear('rect', { x: -ancho / 2, y: -3, width: ancho, height: 6, class: 'caja-cinta' }, g);
    crear('rect', { x: -ancho / 2 + 5, y: 3, width: ancho - 10, height: 11, rx: 2, class: 'caja-rotulo' }, g);
    texto(0, 12, etiqueta, 'paquete-etiqueta', g);
    const angulo = Math.atan2(haciaY - desdeY, haciaX - desdeX) * 180 / Math.PI;
    const flecha = crear('polygon', { points: '0,-4 9,0 0,4', class: 'paquete-flecha' }, g);
    flecha.setAttribute('transform', `translate(${ancho / 2 + 8}, 0) rotate(${angulo})`);
  }

  function pintarPaquetes(sim, t, elegido, alElegir) {
    const capa = document.getElementById('paquetes');
    while (capa.firstChild) capa.removeChild(capa.firstChild);
    if (!sim) {
      svg.querySelectorAll('.activo, .recibe, .reenvia, .abierto, .salida').forEach(el => {
        el.classList.remove('activo', 'recibe', 'reenvia', 'abierto', 'salida');
      });
      return;
    }

    let activo = null;
    let recibe = null;
    let reenvia = null;
    let saleDe = null;
    sim.viajes.forEach(viaje => {
      if (viaje.clase === 'arp' || viaje.clase === 'icmp') return;
      const puesto = presentar(viaje, t);
      if (!puesto) return;
      const { salto, fraccion, enEquipo, ultimo, sale } = puesto;
      if (!enEquipo && !salto.perdido) activo = salto;
      if (enEquipo && ultimo) recibe = salto.hacia;
      if (enEquipo && !ultimo) reenvia = salto.hacia;
      if (sale) saleDe = salto.desde;

      const enlace = N.ENLACES.find(e => e.id === salto.enlace);
      const [p, q] = extremos(enlace, salto.desde);
      let x = p.x + (q.x - p.x) * fraccion;
      let y = p.y + (q.y - p.y) * fraccion;
      let haciaX = q.x;
      let haciaY = q.y;
      if (enEquipo && !ultimo) {
        x = q.x + (p.x - q.x) * 0.16;
        y = q.y + (p.y - q.y) * 0.16;
        const siguiente = viaje.saltos[viaje.saltos.indexOf(salto) + 1];
        const enlaceSig = N.ENLACES.find(e => e.id === siguiente.enlace);
        const salida = extremos(enlaceSig, siguiente.desde);
        haciaX = salida[1].x;
        haciaY = salida[1].y;
      } else if (enEquipo) {
        const meta = centro(salto.hacia);
        x = q.x + (meta.x - q.x) * 0.18;
        y = q.y + (meta.y - q.y) * 0.18;
      }

      if (!enEquipo && !salto.perdido) {
        crear('line', { x1: p.x, y1: p.y, x2: x, y2: y, class: 'cable-recorrido' }, capa);
      }

      const clases = ['paquete'];
      if (salto.perdido && t >= salto.t1) clases.push('perdido');
      if (enEquipo) clases.push(ultimo ? 'en-socket' : 'en-router');
      if (viaje.id === elegido) clases.push('elegido');
      const g = crear('g', {
        class: clases.join(' '), tabindex: '0', role: 'button',
        'aria-label': `${viaje.etiqueta}, de ${N.NODOS[salto.desde].nombre} a ${N.NODOS[salto.hacia].nombre}`
      }, capa);
      g.setAttribute('transform', `translate(${x}, ${y})`);
      dibujarCaja(g, viaje.etiqueta, haciaX, haciaY, x, y);
      if (salto.perdido && t >= salto.t1) texto(0, -24, 'perdido', 'paquete-perdido', g);
      else if (sale) texto(0, -24, 'sale del socket', 'paquete-accion', g);
      else if (enEquipo) texto(0, -24, ultimo ? 'entra al socket' : 'reenvía', 'paquete-accion', g);

      const elegir = () => alElegir(viaje.id, salto.t0);
      g.addEventListener('click', elegir);
      g.addEventListener('keydown', ev => { if (ev.key === 'Enter') elegir(); });
    });

    svg.querySelectorAll('.cable, .enlace').forEach(linea => {
      linea.classList.toggle('activo', !!(activo && linea.getAttribute('data-enlace') === activo.enlace));
    });
    svg.querySelectorAll('.nodo').forEach(nodo => {
      const id = nodo.getAttribute('data-nodo');
      nodo.classList.toggle('recibe', id === recibe);
      nodo.classList.toggle('reenvia', id === reenvia);
    });
    svg.querySelectorAll('.socket').forEach(socket => {
      const id = socket.getAttribute('data-socket');
      socket.classList.toggle('abierto', id === recibe);
      socket.classList.toggle('salida', id === saleDe);
    });
  }

  window.Escenario = { dibujarRed, pintarPaquetes, CAJAS };
})();
