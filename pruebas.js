/* Verifica los invariantes de protocolo de los tres módulos.
   Recorre las combinaciones de parámetros de cada escenario y comprueba que
   cada campo cumple su RFC y que las respuestas ofrecidas al estudiante son
   exactamente las alcanzables.

   Uso: node pruebas.js */

const ruta = f => require(`./js/motor/${f}.js`);
['bytes', 'ethernet', 'ipv4', 'transporte', 'aplicacion', 'red',
  'modulo1-udp', 'modulo1-tcp', 'modulo2', 'modulo3'].forEach(ruta);
const N = globalThis.NetEd;

let fallos = 0;
const comprobar = (condicion, mensaje) => {
  if (!condicion) {
    fallos++;
    console.error('  FALLO: ' + mensaje);
  }
};

/* ---------- primitivas ---------- */

comprobar(N.crc32(N.textoABytes('123456789')) === 0xcbf43926, 'CRC-32 no coincide con el vector de prueba');

(function () {
  const cabecera = N.armarIpv4({ origen: '192.168.1.10', destino: '203.0.113.50', protocolo: 6, ttl: 64, identificacion: 1, carga: [1, 2, 3] }).cabecera;
  comprobar(N.verificaChecksum(cabecera), 'el checksum IPv4 no verifica');
  const rota = cabecera.slice();
  rota[8] ^= 0xff;
  comprobar(!N.verificaChecksum(rota), 'un checksum IPv4 alterado verificó igual');
})();

/* ---------- recorrido de una simulación ---------- */

function revisarSimulacion(sim, ctx) {
  const tcp = {};
  const tcpVistos = sim.viajes.filter(v => v.transporte && v.transporte.protocolo === 'TCP')
    .slice().sort((a, b) => a.tCreado - b.tCreado);

  sim.viajes.forEach(viaje => {
    viaje.saltos.forEach((salto, i) => {
      const trama = salto.capas[0];
      const donde = `${ctx} ${viaje.etiqueta} salto ${i}`;
      revisarTrama(trama, donde);
      const ip = salto.capas[1];
      if (ip && ip.protocolo === 'IPv4') revisarIp(ip, viaje, i, donde);

      const enlace = N.ENLACES.find(e => e.id === salto.enlace);
      const interfazDestino = N.NODOS[salto.hacia].interfaces.find(x => x.red === enlace.red);
      const tabla = sim.red.tablaArpEn(salto.desde, salto.t0);
      comprobar(tabla.some(e => e.ip === interfazDestino.ip),
        `${donde}: la trama se armó sin tener la MAC en la tabla ARP`);
    });

    if (viaje.saltos.length > 1) {
      const ipes = viaje.saltos.map(s => s.capas[1]).filter(c => c && c.protocolo === 'IPv4');
      for (let i = 1; i < ipes.length; i++) {
        comprobar(ipes[i].ttl === ipes[i - 1].ttl - 1, `${ctx} ${viaje.etiqueta}: el TTL no baja de a uno`);
        comprobar(ipes[i].checksum !== ipes[i - 1].checksum, `${ctx}: el checksum no cambió al cambiar el TTL`);
        comprobar(ipes[i].carga.join() === ipes[0].carga.join(), `${ctx}: la carga IP cambió en el camino`);
      }
    }
  });

  tcpVistos.forEach(viaje => {
    const seg = viaje.transporte;
    const clave = `${seg.puertoOrigen}>${seg.puertoDestino}`;
    const inversa = `${seg.puertoDestino}>${seg.puertoOrigen}`;
    if (tcp[clave] === undefined) tcp[clave] = seg.seq;
    comprobar(seg.seq === tcp[clave], `${ctx} ${viaje.etiqueta}: Seq ${seg.seq}, se esperaba ${tcp[clave]}`);
    if (seg.banderas.ACK) {
      comprobar(tcp[inversa] !== undefined && seg.ack === tcp[inversa],
        `${ctx} ${viaje.etiqueta}: Ack ${seg.ack}, se esperaba ${tcp[inversa]}`);
    }
    if (viaje.entregado) tcp[clave] += seg.largoSecuencia;
    comprobar(seg.datos.length <= N.MSS, `${ctx}: segmento de ${seg.datos.length} bytes supera el MSS`);
    revisarChecksumTransporte(viaje, 6, ctx);
  });

  sim.viajes.filter(v => v.transporte && v.transporte.protocolo === 'UDP').forEach(viaje => {
    const udp = viaje.transporte;
    comprobar(udp.largo === 8 + udp.datos.length, `${ctx}: largo UDP`);
    comprobar(udp.puertoOrigen >= 1 && udp.puertoDestino <= 65535, `${ctx}: puerto fuera de rango`);
    revisarChecksumTransporte(viaje, 17, ctx);
  });
}

function revisarTrama(trama, donde) {
  const b = trama.bytes;
  comprobar(b.length >= 64 && b.length <= 1518, `${donde}: trama de ${b.length} bytes`);
  const n = b.length;
  const fcs = (b[n - 4] + b[n - 3] * 256 + b[n - 2] * 65536 + b[n - 1] * 16777216) >>> 0;
  comprobar(fcs === N.crc32(b.slice(0, -4)), `${donde}: FCS incorrecto`);
  comprobar(trama.etherType === N.leerU16(b, 12), `${donde}: EtherType`);
  comprobar(trama.relleno === Math.max(0, N.CARGA_MINIMA - trama.largoCarga), `${donde}: relleno`);
  comprobar(trama.largoCarga <= N.MTU, `${donde}: la carga supera la MTU`);
}

function revisarIp(ip, viaje, indice, donde) {
  comprobar(ip.cabecera[0] === 0x45, `${donde}: Version/IHL`);
  comprobar(ip.totalLength === 20 + ip.carga.length, `${donde}: Total Length`);
  comprobar(ip.cabecera.length === 20, `${donde}: cabecera con opciones`);
  comprobar(N.verificaChecksum(ip.cabecera), `${donde}: checksum IP`);
  comprobar(ip.ttl >= 1 && ip.ttl <= 64, `${donde}: TTL ${ip.ttl}`);
}

function revisarChecksumTransporte(viaje, protocolo, ctx) {
  const ip = viaje.saltos[0].capas[1];
  const seg = viaje.transporte.bytes;
  const pseudo = [...N.ipABytes(ip.origen), ...N.ipABytes(ip.destino), 0, protocolo, ...N.u16(seg.length)];
  comprobar(N.verificaChecksum([...pseudo, ...seg]), `${ctx} ${viaje.etiqueta}: checksum de transporte`);
}

/* ---------- preguntas: la respuesta correcta se ofrece, y toda opción se alcanza ---------- */

function revisarPreguntas(combos, simular, preguntas, respuestas, nombre) {
  const alcanzadas = {};
  const ofrecidas = {};
  combos.forEach(params => {
    const sim = simular(params);
    revisarSimulacion(sim, `${nombre} ${JSON.stringify(params)}`);
    const correctas = respuestas(sim);
    preguntas(params).forEach(pregunta => {
      const valores = pregunta.opciones.map(o => o.valor);
      comprobar(valores.includes(correctas[pregunta.id]),
        `${nombre}: la respuesta ${correctas[pregunta.id]} de "${pregunta.id}" no está entre las opciones`);
      (alcanzadas[pregunta.id] = alcanzadas[pregunta.id] || new Set()).add(correctas[pregunta.id]);
      valores.forEach(v => (ofrecidas[pregunta.id] = ofrecidas[pregunta.id] || new Set()).add(v));
    });
    return sim;
  });
  Object.keys(ofrecidas).forEach(id => {
    const a = [...alcanzadas[id]].map(String).sort();
    const o = [...ofrecidas[id]].map(String).sort();
    comprobar(a.join() === o.join(), `${nombre} ${id}: se ofrece ${o.join(' ')} pero solo se alcanza ${a.join(' ')}`);
  });
}

/* ---------- módulo 1 ---------- */

const combosUdp = [];
[1, 2, 3].forEach(mensajes => {
  const patrones = [[]];
  for (let i = 0; i < mensajes; i++) {
    const siguientes = [];
    patrones.forEach(base => ['ninguna', 'ida', 'vuelta'].forEach(perdida => siguientes.push(base.concat(perdida))));
    patrones.length = 0;
    siguientes.forEach(p => patrones.push(p));
  }
  patrones.forEach(perdidas => [5000, 5001].forEach(puertoDestino => [64, 2].forEach(ttl => ['ninguno', 'si'].forEach(timeout => {
    combosUdp.push({ mensajes, perdidas, puertoDestino, ttl, timeout, cachesPobladas: true });
  }))));
});
revisarPreguntas(combosUdp, N.simularM1, N.preguntasM1, N.respuestasM1, 'udp');

(function () {
  const bloqueado = N.simularM1({ mensajes: 2, perdidas: ['ida', 'ninguna'], timeout: 'ninguno', cachesPobladas: true });
  comprobar(bloqueado.resultado.bloqueadoEn === 0, 'sin timeout y con la ida perdida, el cliente debería quedar bloqueado');
  comprobar(!bloqueado.resultado.termina, 'un cliente bloqueado no llega a close()');

  const icmp = bloqueado.viajes.filter(v => v.transporte && v.transporte.protocolo === 'ICMP');
  comprobar(icmp.length === 0, 'una pérdida en silencio no genera ICMP');

  const puertoCerrado = N.simularM1({ mensajes: 1, perdidas: ['ninguna'], puertoDestino: 5001, timeout: 'si', cachesPobladas: true });
  const portUnreach = puertoCerrado.viajes.find(v => v.transporte && v.transporte.tipo === 3);
  comprobar(portUnreach && portUnreach.transporte.codigo === 3, 'puerto cerrado: falta ICMP Port Unreachable');

  const ttlAgotado = N.simularM1({ mensajes: 1, perdidas: ['ninguna'], ttl: 2, timeout: 'si', cachesPobladas: true });
  const timeExceeded = ttlAgotado.viajes.find(v => v.transporte && v.transporte.tipo === 11);
  comprobar(timeExceeded && timeExceeded.desde === 'r2', 'TTL 2: el Time Exceeded debería generarlo R2');
})();

revisarPreguntas(
  [4, 16, 1024].flatMap(buff => [true, false].map(marcador => ({ buff, marcador, cachesPobladas: true }))),
  N.simularM1Tcp, N.preguntasM1Tcp, N.respuestasM1Tcp, 'tcp'
);

(function () {
  const conMarca = N.simularM1Tcp({ buff: 4, marcador: true, cachesPobladas: true });
  comprobar(conMarca.resultado.bytesMensaje === 35, `el mensaje del curso mide ${conMarca.resultado.bytesMensaje} bytes, no 35`);
  comprobar(conMarca.resultado.lecturas === 9 && conMarca.resultado.responde, 'con buffer de 4 el servidor debería leer 9 veces y responder');
  const datos = conMarca.viajes.find(v => v.etiqueta === 'datos');
  comprobar(datos.transporte.seq === 1001 && datos.transporte.datos.length === 35, 'el segmento de datos no parte en Seq=1001');
  const syn = conMarca.viajes.find(v => v.etiqueta === 'SYN');
  comprobar(syn.transporte.banderas.SYN && syn.transporte.largoSecuencia === 1, 'el SYN debería consumir un número de secuencia');
})();

/* ---------- módulo 2 ---------- */

revisarPreguntas(
  N.RUTAS_HTTP.flatMap(ruta => ['GET', 'HEAD'].flatMap(metodo => [true, false].flatMap(host =>
    ['close', 'keep-alive'].map(connection => ({ ruta, metodo, host, connection }))))),
  N.simularHttp, N.preguntasHttp, N.respuestasHttp, 'http'
);

(function () {
  const png = N.simularHttp({ ruta: '/logo.png', metodo: 'GET', host: true, connection: 'close' });
  const cuerpo = png.viajes.filter(v => v.etiqueta.startsWith('respuesta')).reduce((acc, v) => acc.concat(v.transporte.datos), []);
  const esperado = N.responderHttp(N.serializarPeticion({ metodo: 'GET', ruta: '/logo.png', host: true, connection: 'close' }));
  comprobar(cuerpo.join() === esperado.bytes.join(), 'los segmentos de la respuesta no reconstruyen el mensaje HTTP');
  comprobar(esperado.bytes.slice(esperado.cabecera.length).length === Number(esperado.lineas.find(l => l.startsWith('Content-Length')).split(': ')[1]),
    'Content-Length no coincide con los bytes del cuerpo');

  const head = N.responderHttp(N.serializarPeticion({ metodo: 'HEAD', ruta: '/', host: true, connection: 'close' }));
  comprobar(head.cuerpo.length === 0 && head.largoCuerpoAnunciado > 0, 'HEAD debería anunciar el cuerpo sin enviarlo');

  const sinHost = N.responderHttp(N.serializarPeticion({ metodo: 'GET', ruta: '/', host: false, connection: 'close' }));
  comprobar(sinHost.codigo === 400, 'sin Host se esperaba 400');
  const inexistente = N.responderHttp(N.serializarPeticion({ metodo: 'GET', ruta: '/no-existe', host: true, connection: 'close' }));
  comprobar(inexistente.codigo === 404, 'ruta inexistente: se esperaba 404');
})();

revisarPreguntas(
  [1, 28].flatMap(tipo => [false, true].map(rd => ({ tipo, rd, cachesPobladas: true }))),
  N.simularDns, N.preguntasDns, N.respuestasDns, 'dns'
);

(function () {
  const consulta = N.armarDns({ id: 0, nombre: 'example.com', tipo: 1, rd: false });
  const esperada = '00 00 00 00 00 01 00 00 00 00 00 00 07 65 78 61 6D 70 6C 65 03 63 6F 6D 00 00 01 00 01';
  comprobar(N.aHex(consulta.bytes) === esperada, 'la consulta DNS no coincide con el ejemplo del curso');

  const respuesta = N.armarDns({
    id: 0, nombre: 'example.com', tipo: 1, rd: false,
    respuesta: { ra: true, registros: [{ tipo: 1, ip: '93.184.216.34', ttl: 0x184c }] }
  });
  comprobar(respuesta.flags === 0x8080, `flags de la respuesta: ${N.hex(respuesta.flags, 4)}`);
  comprobar(N.aHex(respuesta.bytes).endsWith('C0 0C 00 01 00 01 00 00 18 4C 00 04 5D B8 D8 22'),
    'el registro de la respuesta no coincide con el ejemplo del curso');

  const conRecursion = N.armarDns({ id: 0, nombre: 'example.com', tipo: 1, rd: true, respuesta: { ra: true, registros: [] } });
  comprobar(conRecursion.flags === 0x8180, 'con RD=1 los flags deberían ser 0x8180');
})();

/* ---------- módulo 3 ---------- */

revisarPreguntas(
  ['tcp', 'udp'].flatMap(transporte => ['ninguna', '1', '2', '3'].map(perdida => ({ transporte, perdida }))),
  N.simularM3, N.preguntasM3, N.respuestasM3, 'transporte'
);

(function () {
  const perdida = N.simularM3({ transporte: 'tcp', perdida: '2' });
  const perdido = perdida.viajes.find(v => v.perdido);
  const reenvio = perdida.viajes.find(v => v.etiqueta === 'retransmisión 2');
  comprobar(perdido && reenvio, 'la pérdida no produjo retransmisión');
  comprobar(reenvio.transporte.seq === perdido.transporte.seq, 'la retransmisión cambió el número de secuencia');
  comprobar(reenvio.transporte.datos.join() === perdido.transporte.datos.join(), 'la retransmisión cambió los bytes');
  comprobar(perdida.resultado.recibidos === 3, 'TCP debería entregar los tres segmentos pese a la pérdida');

  const udp = N.simularM3({ transporte: 'udp', perdida: '2' });
  comprobar(udp.resultado.recibidos === 2 && udp.resultado.retransmisiones === 0, 'UDP no debería recuperar el datagrama perdido');

  const trozos = N.trozosDe(N.cargaM3());
  comprobar(trozos.length === 3 && trozos[0].length === N.MSS && trozos[2].length === 80, 'la carga no se parte en 1460, 1460 y 80');
  const sanos = N.simularM3({ transporte: 'tcp', perdida: 'ninguna' });
  const entregados = sanos.viajes.filter(v => v.etiqueta.startsWith('datos')).reduce((acc, v) => acc.concat(v.transporte.datos), []);
  comprobar(entregados.join() === N.cargaM3().join(), 'los segmentos TCP no reconstruyen la carga original');
})();

console.log(fallos ? `\n${fallos} fallos` : '\nTodas las pruebas pasaron');
process.exit(fallos ? 1 : 0);
