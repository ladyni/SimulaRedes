/* Módulo 1 — Sockets UDP: el ciclo de comunicación no orientada a conexión.
   Cliente: socket() → sendto() → recvfrom() → close().
   Servidor: socket() → bind() → recvfrom() ⇄ sendto().
   Las pérdidas se eligen a mano, mensaje por mensaje, para que el caso sea
   reproducible (netem las sortea; aquí las decide el estudiante). */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const PUERTO_SERVIDOR = 5000;
const TEXTOS = ['hola', '¿llegó?', 'chao'];
/* El timeout supera cualquier viaje que sí llega a destino: solo se cumple
   cuando la respuesta nunca fue enviada. El valor es tiempo de simulación. */
const TIMEOUTS = { ninguno: null, si: 20000 };
const PERDIDAS = ['ninguna', 'ida', 'vuelta'];

  const PARAMS_M1 = {
    mensajes: 2,
    perdidas: ['ninguna', 'vuelta', 'ninguna'],
    puertoDestino: 5000,
    timeout: 'ninguno',
    ttl: 64,
    puertoCliente: 50123,
    cachesPobladas: false
  };

  /* Código del cliente y del servidor, al estilo del material del curso.
     Cada línea tiene un id para resaltarla mientras corre la simulación. */
  function codigoM1(entrada) {
    const p = normalizarM1(entrada);
    const lista = TEXTOS.slice(0, p.mensajes).map(t => `'${t}'`).join(', ');
    const cliente = [
      { id: null, texto: '# cliente.py' },
      { id: 'c-socket', texto: 's = socket.socket(AF_INET, SOCK_DGRAM)' }
    ];
    if (p.timeout !== 'ninguno') cliente.push({ id: 'c-timeout', texto: 's.settimeout(TIMEOUT)  # alcanza para un viaje completo' });
    if (p.ttl !== 64) cliente.push({ id: 'c-ttl', texto: `s.setsockopt(IPPROTO_IP, IP_TTL, ${p.ttl})` });
    cliente.push(
      { id: null, texto: `for msg in [${lista}]:` },
      { id: 'c-sendto', texto: `    s.sendto(msg.encode(), ('${N.ipDe('servidor')}', ${p.puertoDestino}))` }
    );
    if (p.timeout !== 'ninguno') {
      cliente.push(
        { id: null, texto: '    try:' },
        { id: 'c-recv', texto: '        datos, origen = s.recvfrom(1024)' },
        { id: 'c-excepcion', texto: '    except socket.timeout: print("timeout")' }
      );
    } else {
      cliente.push({ id: 'c-recv', texto: '    datos, origen = s.recvfrom(1024)' });
    }
    cliente.push({ id: 'c-close', texto: 's.close()' });

    const servidor = [
      { id: null, texto: '# servidor.py' },
      { id: 's-socket', texto: 's = socket.socket(AF_INET, SOCK_DGRAM)' },
      { id: 's-bind', texto: `s.bind(('0.0.0.0', ${PUERTO_SERVIDOR}))` },
      { id: null, texto: 'while True:' },
      { id: 's-recv', texto: '    datos, origen = s.recvfrom(1024)' },
      { id: 's-sendto', texto: '    s.sendto(datos.upper(), origen)' }
    ];
    return { cliente, servidor };
  }

  function normalizarM1(entrada = {}) {
    const p = { ...PARAMS_M1, ...entrada };
    p.mensajes = Math.min(3, Math.max(1, parseInt(p.mensajes, 10) || 1));
    p.perdidas = [0, 1, 2].map(i => (PERDIDAS.includes((entrada.perdidas || [])[i]) ? entrada.perdidas[i] : PARAMS_M1.perdidas[i]));
    p.puertoDestino = [5000, 5001].includes(Number(p.puertoDestino)) ? Number(p.puertoDestino) : 5000;
    p.timeout = Object.keys(TIMEOUTS).includes(p.timeout) ? p.timeout : 'ninguno';
    p.ttl = [64, 2].includes(Number(p.ttl)) ? Number(p.ttl) : 64;
    const pc = parseInt(p.puertoCliente, 10);
    p.puertoCliente = pc >= N.EFIMERO_MIN && pc <= N.EFIMERO_MAX ? pc : PARAMS_M1.puertoCliente;
    p.cachesPobladas = !!p.cachesPobladas;
    return p;
  }

  function simularM1(entrada) {
    const p = normalizarM1(entrada);
    const red = new N.Red({ cachesPobladas: p.cachesPobladas });
    const ipServidor = N.ipDe('servidor');
    const ipCliente = N.ipDe('cliente');
    const timeout = TIMEOUTS[p.timeout];
    const llamadas = [];
    const llamar = (t, lado, linea, estado, texto) => llamadas.push({ t, lado, linea, estado, texto });

    const res = {
      servidorRecibio: 0, clienteRecibio: 0, termina: false,
      confundidas: 0, timeouts: 0, enviados: 0, bloqueadoEn: null,
      detalle: TEXTOS.slice(0, p.mensajes).map(texto => ({ texto, ida: null, vuelta: null, cliente: 'no-enviado' }))
    };

    llamar(0, 'servidor', 's-socket', 'ejecuta', 'socket(): crea un socket UDP.');
    llamar(80, 'servidor', 's-bind', 'ejecuta', `bind(): reserva el puerto ${PUERTO_SERVIDOR}. Sin bind, nadie sabría dónde escribirle.`);
    llamar(160, 'servidor', 's-recv', 'bloqueado', 'recvfrom(): espera un datagrama. El programa está detenido.');
    llamar(240, 'cliente', 'c-socket', 'ejecuta', 'socket(): sin bind. El sistema le asigna un puerto efímero al primer envío.');
    let t = 320;
    if (timeout) { llamar(t, 'cliente', 'c-timeout', 'ejecuta', 'settimeout(): la espera tiene límite. Alcanza para cualquier respuesta que el servidor haya enviado.'); t += 60; }
    if (p.ttl !== 64) { llamar(t, 'cliente', 'c-ttl', 'ejecuta', `IP_TTL = ${p.ttl}: el datagrama morirá tras ${p.ttl - 1} router(s).`); t += 60; }

    /* Respuestas que llegarán al socket del cliente, en el orden en que llegan. */
    const buzon = [];

    const atenderEnServidor = (ida, i) => {
      const d = res.detalle[i];
      if (ida.perdido) {
        d.ida = 'perdido';
        red.nota(ida.tFin, `"${d.texto}" se perdió en el enlace entre routers. Nadie avisa: UDP no confirma.`, 'fallo', ida);
        return;
      }
      if (ida.expirado) {
        d.ida = 'ttl';
        const nodo = N.NODOS[ida.expirado.nodo].nombre;
        red.nota(ida.tFin, `${nodo} recibe "${d.texto}" con TTL 1: no puede reenviarlo. Lo descarta.`, 'fallo', ida);
        const icmp = red.enviarIcmp({ t: ida.tFin, desde: ida.expirado.nodo, tipo: 11, codigo: 0, original: ida.expirado.paquete, etiqueta: 'ICMP 11' });
        red.nota(icmp.tFin, `Llega ICMP Time Exceeded desde ${nodo}. El socket UDP no conectado no lo reporta: recvfrom() sigue esperando.`, 'fallo', icmp);
        return;
      }
      if (p.puertoDestino !== PUERTO_SERVIDOR) {
        d.ida = 'puerto';
        red.nota(ida.tFin, `El servidor recibe el datagrama, pero ningún socket hizo bind() al puerto ${p.puertoDestino}. El sistema operativo lo descarta.`, 'fallo', ida);
        const original = ida.saltos[ida.saltos.length - 1].capas[1];
        const icmp = red.enviarIcmp({ t: ida.tFin, desde: 'servidor', tipo: 3, codigo: 3, original, etiqueta: 'ICMP 3' });
        red.nota(icmp.tFin, 'Llega ICMP Port Unreachable. Un socket sin connect() no recibe este error en Linux: recvfrom() sigue esperando.', 'fallo', icmp);
        return;
      }
      d.ida = 'ok';
      res.servidorRecibio++;
      llamar(ida.tFin, 'servidor', 's-recv', 'retorna', `recvfrom() devuelve "${d.texto}" y la dirección de origen (${ipCliente}, ${p.puertoCliente}).`);
      red.nota(ida.tFin, `El servidor lee "${d.texto}". Aprende quién le escribió desde el propio datagrama: no hubo conexión previa.`, 'ok', ida);
      const tEnvio = ida.tFin + 60;
      const respuesta = d.texto.toUpperCase();
      llamar(tEnvio, 'servidor', 's-sendto', 'ejecuta', `sendto("${respuesta}", origen): responde a la dirección que trajo el datagrama.`);
      const vuelta = red.enviarUdp({
        t: tEnvio, desde: 'servidor', hasta: 'cliente', puertoOrigen: PUERTO_SERVIDOR, puertoDestino: p.puertoCliente,
        datos: N.textoABytes(respuesta), etiqueta: `"${respuesta}"`, perder: p.perdidas[i] === 'vuelta',
        aplicacion: pduEco(respuesta), meta: { mensaje: i, sentido: 'vuelta' }
      });
      llamar(tEnvio + 40, 'servidor', 's-recv', 'bloqueado', 'recvfrom(): vuelve a esperar el siguiente datagrama, de quien sea.');
      if (vuelta.perdido) {
        d.vuelta = 'perdido';
        red.nota(vuelta.tFin, `La respuesta "${respuesta}" se perdió. El servidor ya procesó el mensaje, pero el cliente no lo sabe.`, 'fallo', vuelta);
      } else {
        d.vuelta = 'ok';
        buzon.push({ t: vuelta.tFin, texto: respuesta, de: i, viaje: vuelta, leida: false });
      }
    };

    let cerrado = null;
    for (let i = 0; i < p.mensajes; i++) {
      const d = res.detalle[i];
      llamar(t, 'cliente', 'c-sendto', 'ejecuta', `sendto("${d.texto}"): entrega el datagrama al sistema y sigue. No espera confirmación.`);
      res.enviados++;
      const ida = red.enviarUdp({
        t, desde: 'cliente', hasta: 'servidor', puertoOrigen: p.puertoCliente, puertoDestino: p.puertoDestino,
        datos: N.textoABytes(d.texto), ttl: p.ttl, etiqueta: `"${d.texto}"`, perder: p.perdidas[i] === 'ida',
        aplicacion: pduEco(d.texto), meta: { mensaje: i, sentido: 'ida' }
      });
      red.nota(t, `Cliente envía "${d.texto}" a ${ipServidor}:${p.puertoDestino} desde el puerto ${p.puertoCliente}.`, 'envio', ida);
      atenderEnServidor(ida, i);

      const tRecv = t + 60;
      llamar(tRecv, 'cliente', 'c-recv', 'bloqueado', timeout
        ? 'recvfrom(): espera una respuesta, con el timeout configurado.'
        : 'recvfrom(): espera una respuesta. Sin timeout, puede esperar para siempre.');

      const disponible = buzon.find(x => !x.leida);
      if (disponible && (timeout === null || disponible.t <= tRecv + timeout)) {
        disponible.leida = true;
        const tRet = Math.max(disponible.t, tRecv);
        res.clienteRecibio++;
        const confundida = disponible.de !== i;
        d.cliente = confundida ? 'recibio-otra' : 'recibio';
        if (confundida) res.confundidas++;
        llamar(tRet, 'cliente', 'c-recv', 'retorna', confundida
          ? `recvfrom() devuelve "${disponible.texto}", la respuesta atrasada de "${TEXTOS[disponible.de]}". El cliente no puede notarlo.`
          : `recvfrom() devuelve "${disponible.texto}".`);
        red.nota(tRet, confundida
          ? `El cliente lee "${disponible.texto}" creyendo que responde a "${d.texto}". UDP no numera los mensajes.`
          : `El cliente lee "${disponible.texto}".`, confundida ? 'fallo' : 'ok', disponible.viaje);
        t = tRet + 80;
      } else if (timeout !== null) {
        const tExc = tRecv + timeout;
        res.timeouts++;
        d.cliente = 'timeout';
        llamar(tExc, 'cliente', 'c-excepcion', 'excepcion', 'socket.timeout: ninguna respuesta llegó. El cliente no puede saber si se perdió la ida, la vuelta, o si el puerto estaba cerrado.');
        red.nota(tExc, `Timeout esperando respuesta a "${d.texto}". El cliente sigue con el siguiente mensaje.`, 'fallo');
        t = tExc + 80;
      } else {
        d.cliente = 'bloqueado';
        res.bloqueadoEn = i;
        red.nota(tRecv, `El cliente queda bloqueado en recvfrom() para siempre: ninguna respuesta va a llegar y no hay timeout.`, 'fallo');
        break;
      }
    }

    if (res.bloqueadoEn === null) {
      cerrado = t;
      res.termina = true;
      llamar(t, 'cliente', 'c-close', 'fin', 'close(): libera el puerto. No se avisa a nadie: no había conexión que cerrar.');
      red.nota(t, `El cliente cierra su socket. El puerto ${p.puertoCliente} queda libre.`, 'info');
      buzon.filter(x => !x.leida).forEach(x => {
        if (x.t <= cerrado) {
          red.nota(cerrado, `"${x.texto}" estaba en el búfer del socket y nadie lo leyó: se descarta al cerrar.`, 'fallo', x.viaje);
          return;
        }
        const original = x.viaje.saltos[x.viaje.saltos.length - 1].capas[1];
        red.nota(x.t, `"${x.texto}" llega después de close(): el puerto ${p.puertoCliente} ya no tiene socket.`, 'fallo', x.viaje);
        const icmp = red.enviarIcmp({ t: x.t, desde: 'cliente', tipo: 3, codigo: 3, original, etiqueta: 'ICMP 3' });
        red.nota(icmp.tFin, 'El servidor recibe ICMP Port Unreachable por esa respuesta. Su socket sin connect() tampoco lo reporta.', 'fallo', icmp);
      });
    }

    llamadas.sort((a, b) => a.t - b.t);
    red.notas.sort((a, b) => a.t - b.t);
    return { modulo: 1, params: p, red, viajes: red.viajes, notas: red.notas, llamadas, resultado: res, tFin: red.tFinal() + 200 };
  }

  function pduEco(texto) {
    const bytes = N.textoABytes(texto);
    return {
      capa: 'aplicacion', protocolo: 'Datos', bytes,
      resumen: `"${texto}" (${bytes.length} bytes)`,
      campos: [N.campo('Mensaje', bytes.length * 8, `"${texto}"`, bytes.length !== texto.length ? `${texto.length} caracteres, ${bytes.length} bytes en UTF-8.` : null)]
    };
  }

  function preguntasM1(entrada) {
    const p = normalizarM1(entrada);
    const rango = Array.from({ length: p.mensajes + 1 }, (_, n) => ({ valor: n, etiqueta: String(n) }));
    return [
      { id: 'servidor', texto: '¿Cuántos mensajes lee el programa servidor con recvfrom()?', opciones: rango },
      { id: 'cliente', texto: '¿Cuántas veces recvfrom() le entrega datos al cliente?', opciones: rango },
      { id: 'termina', texto: '¿El cliente llega a close()?', opciones: [
        { valor: true, etiqueta: 'Sí, termina' },
        { valor: false, etiqueta: 'No, queda bloqueado' }
      ] }
    ];
  }

  function respuestasM1(sim) {
    const r = sim.resultado;
    return { servidor: r.servidorRecibio, cliente: r.clienteRecibio, termina: r.termina };
  }

  Object.assign(N, { PARAMS_M1, TEXTOS_M1: TEXTOS, TIMEOUTS_M1: TIMEOUTS, PUERTO_SERVIDOR_M1: PUERTO_SERVIDOR, normalizarM1, simularM1, preguntasM1, respuestasM1, codigoM1 });
})(typeof globalThis !== 'undefined' ? globalThis : window);
