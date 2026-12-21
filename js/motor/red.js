/* La red simulada: cinco equipos, cuatro enlaces y reenvío salto a salto.
   En cada enlace se arma una trama nueva (otras MAC, otro FCS); el paquete IP
   sigue igual salvo el TTL y su checksum, que cambian en cada router.
   Los tiempos son unidades ilustrativas ("ms" de simulación), no medidas. */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const TIEMPO = { host: 90, router: 60, enlace: 320, arp: 40 };

  const NODOS = {
    cliente: {
      nombre: 'Cliente', tipo: 'host',
      descripcion: 'Inicia la conexión: abre el socket, arma el mensaje y lo envía. También recibe las respuestas del servidor.',
      interfaces: [{ nombre: 'eth0', ip: '192.168.1.10', mac: '02:00:00:00:01:0A', red: '192.168.1.0/24' }],
      rutas: [
        { destino: '192.168.1.0/24', via: null, interfaz: 'eth0' },
        { destino: '0.0.0.0/0', via: '192.168.1.1', interfaz: 'eth0' }
      ]
    },
    r1: {
      nombre: 'Router R1', tipo: 'router',
      descripcion: 'Router de tu red local. Lee la IP de destino, resta 1 al TTL y reenvía el paquete hacia R2 por la interfaz correcta.',
      interfaces: [
        { nombre: 'eth0', ip: '192.168.1.1', mac: '02:00:00:00:01:01', red: '192.168.1.0/24' },
        { nombre: 'eth1', ip: '198.51.100.1', mac: '02:00:00:00:02:01', red: '198.51.100.0/30' }
      ],
      rutas: [
        { destino: '192.168.1.0/24', via: null, interfaz: 'eth0' },
        { destino: '198.51.100.0/30', via: null, interfaz: 'eth1' },
        { destino: '0.0.0.0/0', via: '198.51.100.2', interfaz: 'eth1' }
      ]
    },
    r2: {
      nombre: 'Router R2', tipo: 'router',
      descripcion: 'Router del lado del servidor. Según la IP de destino, resta 1 al TTL y reenvía el paquete al tramo final: al servidor o al DNS.',
      interfaces: [
        { nombre: 'eth0', ip: '198.51.100.2', mac: '02:00:00:00:02:02', red: '198.51.100.0/30' },
        { nombre: 'eth1', ip: '203.0.113.1', mac: '02:00:00:00:03:01', red: '203.0.113.0/24' }
      ],
      rutas: [
        { destino: '203.0.113.0/24', via: null, interfaz: 'eth1' },
        { destino: '198.51.100.0/30', via: null, interfaz: 'eth0' },
        { destino: '192.168.1.0/24', via: '198.51.100.1', interfaz: 'eth0' }
      ]
    },
    servidor: {
      nombre: 'Servidor', tipo: 'host',
      descripcion: 'Escucha en su puerto, recibe el mensaje del cliente y le envía la respuesta de vuelta.',
      interfaces: [{ nombre: 'eth0', ip: '203.0.113.50', mac: '02:00:00:00:03:32', red: '203.0.113.0/24' }],
      rutas: [
        { destino: '203.0.113.0/24', via: null, interfaz: 'eth0' },
        { destino: '0.0.0.0/0', via: '203.0.113.1', interfaz: 'eth0' }
      ]
    },
    dns: {
      nombre: 'Servidor DNS', tipo: 'host',
      descripcion: 'Responde consultas de nombres: traduce un dominio (ej. ejemplo.com) a su dirección IP.',
      interfaces: [{ nombre: 'eth0', ip: '203.0.113.53', mac: '02:00:00:00:03:35', red: '203.0.113.0/24' }],
      rutas: [
        { destino: '203.0.113.0/24', via: null, interfaz: 'eth0' },
        { destino: '0.0.0.0/0', via: '203.0.113.1', interfaz: 'eth0' }
      ]
    }
  };

  const ENLACES = [
    { id: 'L1', a: 'cliente', b: 'r1', red: '192.168.1.0/24' },
    { id: 'L2', a: 'r1', b: 'r2', red: '198.51.100.0/30' },
    { id: 'L3', a: 'r2', b: 'servidor', red: '203.0.113.0/24' },
    { id: 'L4', a: 'r2', b: 'dns', red: '203.0.113.0/24' }
  ];

  /* Enlace donde el simulador provoca las pérdidas: el tramo entre routers. */
  const ENLACE_PERDIDAS = 'L2';

  const prefijo = cidr => Number(cidr.split('/')[1]);
  const ipDe = nodo => NODOS[nodo].interfaces[0].ip;
  const interfaz = (nodo, nombre) => NODOS[nodo].interfaces.find(i => i.nombre === nombre);

  /* Coincidencia del prefijo más largo, como en cualquier tabla de rutas. */
  function buscarRuta(nodo, ip) {
    const candidatas = NODOS[nodo].rutas.filter(r => N.enRed(ip, r.destino));
    if (!candidatas.length) return null;
    return candidatas.slice().sort((a, b) => prefijo(b.destino) - prefijo(a.destino))[0];
  }

  function duenoDeIp(ip) {
    for (const id of Object.keys(NODOS)) {
      const i = NODOS[id].interfaces.find(x => x.ip === ip);
      if (i) return { nodo: id, interfaz: i };
    }
    return null;
  }

  const enlaceEntre = (a, b) => ENLACES.find(e => (e.a === a && e.b === b) || (e.a === b && e.b === a));
  const interfazEnRed = (nodo, red) => NODOS[nodo].interfaces.find(i => i.red === red);

  /* La IP con la que un equipo sale hacia un destino: la de la interfaz de su ruta. */
  function ipHacia(nodo, destino) {
    return interfaz(nodo, buscarRuta(nodo, destino).interfaz).ip;
  }

  class Red {
    constructor({ cachesPobladas = false } = {}) {
      this.viajes = [];
      this.notas = [];
      this.eventosArp = [];
      this._siguiente = 1;
      this._ipId = { cliente: 0x1a00, r1: 0x2b00, r2: 0x3c00, servidor: 0x4d00, dns: 0x5e00 };
      this.arp = {};
      Object.keys(NODOS).forEach(id => { this.arp[id] = new Map(); });
      if (cachesPobladas) {
        ENLACES.forEach(e => {
          const ia = interfazEnRed(e.a, e.red);
          const ib = interfazEnRed(e.b, e.red);
          this._aprender(e.a, ib.ip, ib.mac, -Infinity);
          this._aprender(e.b, ia.ip, ia.mac, -Infinity);
        });
      }
    }

    _aprender(nodo, ip, mac, t) {
      this.arp[nodo].set(ip, { mac, listo: t });
      this.eventosArp.push({ t, nodo, ip, mac });
    }

    /* Tabla ARP de un equipo tal como estaba en el instante t. */
    tablaArpEn(nodo, t) {
      const tabla = new Map();
      this.eventosArp.filter(e => e.nodo === nodo && e.t <= t).forEach(e => tabla.set(e.ip, e.mac));
      return Array.from(tabla, ([ip, mac]) => ({ ip, mac }));
    }

    siguienteIdIp(nodo) {
      this._ipId[nodo] = (this._ipId[nodo] + 1) & 0xffff;
      return this._ipId[nodo];
    }

    nota(t, texto, tipo = 'info', viaje = null) {
      this.notas.push({ t, texto, tipo, viaje: viaje ? viaje.id : null });
    }

    _registrar(viaje) {
      viaje.id = this._siguiente++;
      this.viajes.push(viaje);
      return viaje;
    }

    /* ARP (RFC 826): pregunta por difusión y respuesta directa. El que responde
       también aprende la MAC de quien preguntó, así que la vuelta no necesita ARP.
       Un paquete que encuentra la consulta en curso espera a que termine. */
    _resolverArp(nodo, iface, ipSiguiente, t) {
      const entrada = this.arp[nodo].get(ipSiguiente);
      if (entrada) return { mac: entrada.mac, t: Math.max(t, entrada.listo) };

      const vecino = duenoDeIp(ipSiguiente);
      const enlace = enlaceEntre(nodo, vecino.nodo);
      const pedido = N.armarArp({ operacion: 1, macEmisor: iface.mac, ipEmisor: iface.ip, macObjetivo: N.MAC_CERO, ipObjetivo: ipSiguiente });
      const t1 = t + TIEMPO.enlace;
      const vPedido = this._registrar({
        etiqueta: 'ARP ?', clase: 'arp', desde: nodo, hacia: vecino.nodo, tCreado: t, tFin: t1,
        entregado: true, perdido: false, difusion: true,
        saltos: [{ enlace: enlace.id, desde: nodo, hacia: vecino.nodo, t0: t, t1, capas: [
          N.armarTrama({ macDestino: N.MAC_DIFUSION, macOrigen: iface.mac, etherType: N.ETHERTYPE.ARP, carga: pedido.bytes }), pedido
        ] }],
        resumen: pedido.resumen
      });
      this.nota(t, `${NODOS[nodo].nombre} no conoce la MAC de ${ipSiguiente}. Pregunta por ARP a todo el enlace (difusión). El paquete espera.`, 'arp', vPedido);
      this._aprender(vecino.nodo, iface.ip, iface.mac, t1);

      const respuesta = N.armarArp({ operacion: 2, macEmisor: vecino.interfaz.mac, ipEmisor: ipSiguiente, macObjetivo: iface.mac, ipObjetivo: iface.ip });
      const r0 = t1 + TIEMPO.arp;
      const r1 = r0 + TIEMPO.enlace;
      const vResp = this._registrar({
        etiqueta: 'ARP', clase: 'arp', desde: vecino.nodo, hacia: nodo, tCreado: r0, tFin: r1,
        entregado: true, perdido: false,
        saltos: [{ enlace: enlace.id, desde: vecino.nodo, hacia: nodo, t0: r0, t1: r1, capas: [
          N.armarTrama({ macDestino: iface.mac, macOrigen: vecino.interfaz.mac, etherType: N.ETHERTYPE.ARP, carga: respuesta.bytes }), respuesta
        ] }],
        resumen: respuesta.resumen
      });
      this.nota(r0, `${NODOS[vecino.nodo].nombre} responde: ${ipSiguiente} está en ${vecino.interfaz.mac}. Queda en la tabla ARP de ${NODOS[nodo].nombre}.`, 'arp', vResp);
      this._aprender(nodo, ipSiguiente, vecino.interfaz.mac, r1);
      return { mac: vecino.interfaz.mac, t: r1 };
    }

    /* Envía un paquete IP desde un equipo y lo sigue salto a salto hasta que
       se entrega, se pierde o se le agota el TTL. */
    enviar({ t, desde, ip, etiqueta, clase, perder = false, transporte = null, aplicacion = null, meta = {} }) {
      const viaje = {
        etiqueta, clase, desde, hacia: null, tCreado: t, saltos: [],
        perdido: false, entregado: false, expirado: null,
        transporte, aplicacion, meta,
        resumen: transporte ? transporte.resumen : ip.resumen
      };
      let nodo = desde;
      let paquete = ip;
      let tiempo = t + TIEMPO.host;

      for (let guarda = 0; guarda < 16; guarda++) {
        const ruta = buscarRuta(nodo, paquete.destino);
        const iface = interfaz(nodo, ruta.interfaz);
        const ipSiguiente = ruta.via || paquete.destino;
        const vecino = duenoDeIp(ipSiguiente);
        const resuelto = this._resolverArp(nodo, iface, ipSiguiente, tiempo);
        tiempo = resuelto.t;
        const trama = N.armarTrama({ macDestino: resuelto.mac, macOrigen: iface.mac, etherType: N.ETHERTYPE.IPV4, carga: paquete.bytes });
        const enlace = enlaceEntre(nodo, vecino.nodo);
        const pierde = perder && enlace.id === ENLACE_PERDIDAS;
        const salto = {
          enlace: enlace.id, desde: nodo, hacia: vecino.nodo,
          t0: tiempo, t1: tiempo + (pierde ? TIEMPO.enlace / 2 : TIEMPO.enlace),
          capas: [trama, paquete], perdido: pierde,
          ruta: { destino: ruta.destino, via: ruta.via, interfaz: ruta.interfaz }
        };
        viaje.saltos.push(salto);
        tiempo = salto.t1;
        if (pierde) {
          viaje.perdido = true;
          viaje.tFin = tiempo;
          break;
        }
        nodo = vecino.nodo;
        if (NODOS[nodo].interfaces.some(i => i.ip === paquete.destino)) {
          viaje.entregado = true;
          viaje.hacia = nodo;
          viaje.tFin = tiempo + TIEMPO.host;
          break;
        }
        const reenviado = N.reenviarIpv4(paquete);
        if (!reenviado) {
          viaje.expirado = { nodo, t: tiempo + TIEMPO.router, paquete };
          viaje.tFin = tiempo + TIEMPO.router;
          break;
        }
        tiempo += TIEMPO.router;
        paquete = reenviado;
      }
      return this._registrar(viaje);
    }

    /* Atajo: arma IPv4 + UDP y envía. */
    enviarUdp({ t, desde, hasta, puertoOrigen, puertoDestino, datos, ttl, etiqueta, clase = 'udp', perder = false, aplicacion = null, meta }) {
      const ipOrigen = ipDe(desde);
      const ipDestino = typeof hasta === 'string' && NODOS[hasta] ? ipDe(hasta) : hasta;
      const udp = N.armarUdp({ puertoOrigen, puertoDestino, datos, ipOrigen, ipDestino });
      const ip = N.armarIpv4({ origen: ipOrigen, destino: ipDestino, protocolo: N.PROTOCOLO.UDP, ttl, identificacion: this.siguienteIdIp(desde), carga: udp.bytes });
      return this.enviar({ t, desde, ip, etiqueta, clase, perder, transporte: udp, aplicacion, meta });
    }

    /* Atajo: arma IPv4 + TCP y envía. */
    enviarTcp({ t, desde, hasta, segmento, etiqueta, clase = 'tcp', perder = false, aplicacion = null, meta }) {
      const ip = N.armarIpv4({
        origen: ipDe(desde), destino: ipDe(hasta), protocolo: N.PROTOCOLO.TCP,
        identificacion: this.siguienteIdIp(desde), carga: segmento.bytes
      });
      return this.enviar({ t, desde, ip, etiqueta, clase, perder, transporte: segmento, aplicacion, meta });
    }

    /* El saludo de tres pasos. Devuelve los números de secuencia listos para datos. */
    handshake(t, desde, hasta, puertoOrigen, puertoDestino, isnOrigen, isnDestino) {
      const syn = this._segmento(t, desde, hasta, puertoOrigen, puertoDestino, {
        seq: isnOrigen, ack: 0, banderas: { SYN: true }, mss: N.MSS, etiqueta: 'SYN'
      });
      const synack = this._segmento(syn.tFin, hasta, desde, puertoDestino, puertoOrigen, {
        seq: isnDestino, ack: isnOrigen + 1, banderas: { SYN: true, ACK: true }, mss: N.MSS, etiqueta: 'SYN-ACK'
      });
      const ack = this._segmento(synack.tFin, desde, hasta, puertoOrigen, puertoDestino, {
        seq: isnOrigen + 1, ack: isnDestino + 1, banderas: { ACK: true }, etiqueta: 'ACK'
      });
      return { syn, synack, ack, t: ack.tFin, seqOrigen: isnOrigen + 1, seqDestino: isnDestino + 1 };
    }

    /* Envía un flujo de bytes en segmentos de a lo más MSS, uno a la vez:
       cada segmento espera su ACK antes de que salga el siguiente. */
    flujo(t, desde, hasta, puertoOrigen, puertoDestino, seq, ack, datos, etiqueta, pdu) {
      const viajes = [];
      let seqActual = seq;
      let tiempo = t;
      for (let inicio = 0; inicio < datos.length; inicio += N.MSS) {
        const fin = Math.min(inicio + N.MSS, datos.length);
        const viaje = this._segmento(tiempo, desde, hasta, puertoOrigen, puertoDestino, {
          seq: seqActual, ack, banderas: { ACK: true, PSH: fin === datos.length },
          datos: datos.slice(inicio, fin), etiqueta: `${etiqueta} ${viajes.length + 1}`,
          aplicacion: pdu ? pdu(inicio, fin) : null
        });
        viajes.push(viaje);
        seqActual += fin - inicio;
        const confirmacion = this._segmento(viaje.tFin, hasta, desde, puertoDestino, puertoOrigen, {
          seq: ack, ack: seqActual, banderas: { ACK: true }, etiqueta: 'ACK'
        });
        viajes.push(confirmacion);
        tiempo = confirmacion.tFin;
      }
      return { viajes, seq: seqActual, t: tiempo };
    }

    /* Cierre en cuatro pasos, iniciado por `desde`. */
    cierre(t, desde, hasta, puertoOrigen, puertoDestino, seq, ack) {
      const fin1 = this._segmento(t, desde, hasta, puertoOrigen, puertoDestino, {
        seq, ack, banderas: { FIN: true, ACK: true }, etiqueta: 'FIN'
      });
      const ack1 = this._segmento(fin1.tFin, hasta, desde, puertoDestino, puertoOrigen, {
        seq: ack, ack: seq + 1, banderas: { ACK: true }, etiqueta: 'ACK'
      });
      const fin2 = this._segmento(ack1.tFin, hasta, desde, puertoDestino, puertoOrigen, {
        seq: ack, ack: seq + 1, banderas: { FIN: true, ACK: true }, etiqueta: 'FIN'
      });
      const ack2 = this._segmento(fin2.tFin, desde, hasta, puertoOrigen, puertoDestino, {
        seq: seq + 1, ack: ack + 1, banderas: { ACK: true }, etiqueta: 'ACK'
      });
      return { t: ack2.tFin };
    }

    _segmento(t, desde, hasta, puertoOrigen, puertoDestino, opts) {
      const segmento = N.armarTcp({
        puertoOrigen, puertoDestino,
        seq: opts.seq, ack: opts.ack, banderas: opts.banderas,
        datos: opts.datos || [], mss: opts.mss || null,
        ipOrigen: N.ipDe(desde), ipDestino: N.ipDe(hasta)
      });
      return this.enviarTcp({ t, desde, hasta, segmento, etiqueta: opts.etiqueta, aplicacion: opts.aplicacion || null });
    }

    /* Error ICMP generado por un equipo (router o host) hacia el emisor original. */
    enviarIcmp({ t, desde, tipo, codigo, original, etiqueta }) {
      const icmp = N.armarIcmp({ tipo, codigo, original });
      const ip = N.armarIpv4({
        origen: ipHacia(desde, original.origen), destino: original.origen, protocolo: N.PROTOCOLO.ICMP,
        identificacion: this.siguienteIdIp(desde), carga: icmp.bytes
      });
      return this.enviar({ t, desde, ip, etiqueta, clase: 'icmp', transporte: icmp });
    }

    tFinal() {
      const tiempos = this.viajes.map(v => v.tFin).concat(this.notas.map(n => n.t));
      return tiempos.length ? Math.max(...tiempos) : 0;
    }
  }

  Object.assign(N, {
    TIEMPO, NODOS, ENLACES, ENLACE_PERDIDAS, Red,
    ipDe, buscarRuta, ipHacia, enlaceEntre, duenoDeIp
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
