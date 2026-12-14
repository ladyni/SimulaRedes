/* Módulo 1 — Sockets TCP, con el ejemplo del curso.
   El cliente envía "Hola, este es un mensaje de prueba" más un "\n" que ambos
   acordaron como fin de mensaje. El servidor lee con recv(buff_size) y repite
   hasta ver ese byte. El "\n" no es parte de TCP: es un protocolo de aplicación
   construido sobre el flujo de bytes. */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const MENSAJE = 'Hola, este es un mensaje de prueba';
  const PUERTO = 5000;
  const PUERTO_CLIENTE = 49152;
  const ISN_CLIENTE = 1000;
  const ISN_SERVIDOR = 5000;
  const BUFFERS = [4, 16, 1024];

  const PARAMS_M1_TCP = { buff: 4, marcador: true, cachesPobladas: false };

  function normalizarM1Tcp(entrada = {}) {
    const p = { ...PARAMS_M1_TCP, ...entrada };
    p.buff = BUFFERS.includes(Number(p.buff)) ? Number(p.buff) : 4;
    p.marcador = p.marcador === true || p.marcador === 'si';
    p.cachesPobladas = !!p.cachesPobladas;
    return p;
  }

  const bytesMensaje = marcador => N.textoABytes(MENSAJE + (marcador ? '\n' : ''));

  function lecturasDe(bytes, buff) {
    const lecturas = [];
    for (let i = 0; i < bytes.length; i += buff) {
      const acumulado = bytes.slice(0, Math.min(i + buff, bytes.length));
      lecturas.push({
        desde: i,
        hasta: acumulado.length,
        completo: N.bytesATexto(acumulado).endsWith('\n')
      });
    }
    return lecturas;
  }

  function codigoM1Tcp(entrada) {
    const p = normalizarM1Tcp(entrada);
    const enviado = MENSAJE + (p.marcador ? '\\n' : '');
    const cliente = [
      { id: null, texto: '# tcp_socket_client.py' },
      { id: 'c-socket', texto: 'client_socket = socket.socket(AF_INET, SOCK_STREAM)' },
      { id: 'c-connect', texto: `client_socket.connect(('${N.ipDe('servidor')}', ${PUERTO}))` },
      { id: 'c-armar', texto: `send_message = "${enviado}".encode()` },
      { id: 'c-send', texto: 'client_socket.send(send_message)' },
      { id: 'c-recv', texto: 'respuesta = client_socket.recv(1024)' },
      { id: 'c-close', texto: 'client_socket.close()' }
    ];
    const servidor = [
      { id: null, texto: '# tcp_socket_server.py' },
      { id: 's-socket', texto: 'server_socket = socket.socket(AF_INET, SOCK_STREAM)' },
      { id: 's-bind', texto: `server_socket.bind(('0.0.0.0', ${PUERTO}))` },
      { id: 's-listen', texto: 'server_socket.listen(3)' },
      { id: 's-accept', texto: 'new_socket, addr = server_socket.accept()' },
      { id: 's-recv', texto: `trozo = new_socket.recv(${p.buff})  # repite hasta ver "\\n"` },
      { id: 's-send', texto: 'new_socket.send(respuesta.encode())' },
      { id: 's-close', texto: 'new_socket.close()' }
    ];
    return { cliente, servidor };
  }

  function simularM1Tcp(entrada) {
    const p = normalizarM1Tcp(entrada);
    const red = new N.Red({ cachesPobladas: p.cachesPobladas });
    const datos = bytesMensaje(p.marcador);
    const ipC = N.ipDe('cliente');
    const ipS = N.ipDe('servidor');
    const llamadas = [];
    const llamar = (t, lado, linea, estado, texto) => llamadas.push({ t, lado, linea, estado, texto });

    const seg = (t, desde, hasta, opts) => {
      const segmento = N.armarTcp({
        puertoOrigen: desde === 'cliente' ? PUERTO_CLIENTE : PUERTO,
        puertoDestino: desde === 'cliente' ? PUERTO : PUERTO_CLIENTE,
        seq: opts.seq, ack: opts.ack, banderas: opts.banderas, datos: opts.datos || [],
        ipOrigen: N.ipDe(desde), ipDestino: N.ipDe(hasta),
        mss: opts.banderas.SYN ? N.MSS : null
      });
      return red.enviarTcp({ t, desde, hasta, segmento, etiqueta: opts.etiqueta, aplicacion: opts.aplicacion || null });
    };

    llamar(0, 'servidor', 's-socket', 'ejecuta', 'socket(): crea el socket TCP de escucha.');
    llamar(60, 'servidor', 's-bind', 'ejecuta', `bind(): el servidor queda alcanzable en el puerto ${PUERTO}.`);
    llamar(120, 'servidor', 's-listen', 'ejecuta', 'listen(3): puede dejar hasta 3 conexiones en espera.');
    llamar(180, 'servidor', 's-accept', 'bloqueado', 'accept(): el programa se detiene hasta que un cliente complete el saludo.');
    llamar(240, 'cliente', 'c-socket', 'ejecuta', 'socket(): el cliente todavía no tiene puerto; lo asigna el sistema al conectar.');

    let t = 320;
    llamar(t, 'cliente', 'c-connect', 'bloqueado', `connect(): pide la conexión. Por la red sale un segmento SYN, Seq=${ISN_CLIENTE}.`);
    const syn = seg(t, 'cliente', 'servidor', { seq: ISN_CLIENTE, ack: 0, banderas: { SYN: true }, etiqueta: 'SYN' });
    red.nota(t, `SYN de ${ipC}:${PUERTO_CLIENTE} a ${ipS}:${PUERTO}. El SYN ocupa el número de secuencia ${ISN_CLIENTE}.`, 'envio', syn);

    const synack = seg(syn.tFin, 'servidor', 'cliente', { seq: ISN_SERVIDOR, ack: ISN_CLIENTE + 1, banderas: { SYN: true, ACK: true }, etiqueta: 'SYN-ACK' });
    red.nota(syn.tFin, `El sistema operativo del servidor responde SYN-ACK (Seq=${ISN_SERVIDOR}, Ack=${ISN_CLIENTE + 1}). accept() sigue detenido: falta la confirmación del cliente.`, 'ok', synack);

    const ackHs = seg(synack.tFin, 'cliente', 'servidor', { seq: ISN_CLIENTE + 1, ack: ISN_SERVIDOR + 1, banderas: { ACK: true }, etiqueta: 'ACK' });
    red.nota(synack.tFin, 'El cliente confirma. La conexión queda definida por la 4-tupla (IP y puerto de cada extremo).', 'ok', ackHs);
    llamar(synack.tFin, 'cliente', 'c-connect', 'retorna', 'connect() retorna: el canal está abierto.');
    llamar(ackHs.tFin, 'servidor', 's-accept', 'retorna', `accept() retorna un socket nuevo y la dirección ('${ipC}', ${PUERTO_CLIENTE}). El puerto impreso no es ${PUERTO}: es el del cliente.`);

    const seqDatos = ISN_CLIENTE + 1;
    const ackDatos = ISN_SERVIDOR + 1;
    t = ackHs.tFin + 60;
    llamar(t, 'cliente', 'c-armar', 'ejecuta', p.marcador
      ? 'El cliente agrega "\\n" al final. Esa marca es un acuerdo entre los dos programas, no de TCP.'
      : 'El cliente envía el texto sin marca de fin.');
    t += 40;
    llamar(t, 'cliente', 'c-send', 'ejecuta', `send(): entrega ${datos.length} bytes al sistema. TCP los transporta sin saber que forman un mensaje.`);
    const viajeDatos = seg(t, 'cliente', 'servidor', {
      seq: seqDatos, ack: ackDatos, banderas: { PSH: true, ACK: true }, datos, etiqueta: 'datos',
      aplicacion: pduTexto(MENSAJE, p.marcador)
    });
    red.nota(t, `Viajan ${datos.length} bytes en un solo segmento (caben en el MSS de ${N.MSS}).`, 'envio', viajeDatos);

    const ackDeDatos = seg(viajeDatos.tFin, 'servidor', 'cliente', {
      seq: ackDatos, ack: seqDatos + datos.length, banderas: { ACK: true }, etiqueta: 'ACK'
    });
    red.nota(viajeDatos.tFin, `El servidor confirma con Ack=${seqDatos + datos.length}: recibió hasta el byte ${seqDatos + datos.length - 1}.`, 'ok', ackDeDatos);

    const lecturas = lecturasDe(datos, p.buff);
    let tr = viajeDatos.tFin + 50;
    lecturas.forEach(l => {
      const texto = N.bytesATexto(datos.slice(0, l.hasta));
      llamar(tr, 'servidor', 's-recv', l.completo ? 'retorna' : 'ejecuta',
        `recv(${p.buff}) devuelve los bytes ${l.desde} a ${l.hasta - 1}. ` +
        `Acumulado: "${texto.replace('\n', '\\n')}"` +
        (l.completo ? '. Termina en "\\n": el mensaje está completo.' : '. Aún no aparece "\\n".'));
      tr += 45;
    });

    const resultado = {
      lecturas: lecturas.length,
      completo: lecturas.some(l => l.completo),
      responde: false,
      bytesMensaje: datos.length,
      comentario: ''
    };

    if (!resultado.completo) {
      llamar(tr, 'servidor', 's-recv', 'bloqueado', 'recv() espera más bytes. La marca de fin no va a llegar: el servidor queda bloqueado.');
      llamar(tr, 'cliente', 'c-recv', 'bloqueado', 'recv(1024): espera una respuesta que el servidor nunca envía.');
      red.nota(tr, 'TCP entregó todos los bytes, pero la aplicación no tiene forma de saber que el mensaje terminó. Los dos programas quedan detenidos.', 'fallo');
      resultado.comentario = `recv devolvió datos ${lecturas.length} veces, pero ninguna lectura terminó en "\\n", así que el servidor volvió a llamar y quedó bloqueado. Sin la marca de fin no hay mensaje completo ni respuesta.`;
    } else {
      const textoRespuesta = `Se ha sido recibido con éxito el mensaje: ${MENSAJE}`;
      const respuesta = N.textoABytes(textoRespuesta);
      resultado.responde = true;
      resultado.bytesRespuesta = respuesta.length;
      llamar(tr, 'servidor', 's-send', 'ejecuta', `send(): responde ${respuesta.length} bytes. La "é" de "éxito" ocupa 2 bytes.`);
      const viajeResp = seg(tr, 'servidor', 'cliente', {
        seq: ackDatos, ack: seqDatos + datos.length, banderas: { PSH: true, ACK: true },
        datos: respuesta, etiqueta: 'respuesta', aplicacion: pduTexto(textoRespuesta, false)
      });
      red.nota(tr, `La respuesta mide ${respuesta.length} bytes: son ${textoRespuesta.length} caracteres, porque "é" se codifica en 2 bytes UTF-8.`, 'envio', viajeResp);

      const ackResp = seg(viajeResp.tFin, 'cliente', 'servidor', {
        seq: seqDatos + datos.length, ack: ackDatos + respuesta.length, banderas: { ACK: true }, etiqueta: 'ACK'
      });
      llamar(viajeResp.tFin, 'cliente', 'c-recv', 'retorna', 'recv(1024) devuelve la respuesta completa: cabe de una vez en el buffer.');

      const finS = seg(ackResp.tFin, 'servidor', 'cliente', {
        seq: ackDatos + respuesta.length, ack: seqDatos + datos.length, banderas: { FIN: true, ACK: true }, etiqueta: 'FIN'
      });
      llamar(ackResp.tFin, 'servidor', 's-close', 'fin', 'close(): el servidor cierra su lado de la conexión. El socket de escucha sigue en el puerto 5000.');
      red.nota(ackResp.tFin, 'El FIN del servidor también consume un número de secuencia.', 'info', finS);

      const ackFinS = seg(finS.tFin, 'cliente', 'servidor', {
        seq: seqDatos + datos.length, ack: ackDatos + respuesta.length + 1, banderas: { ACK: true }, etiqueta: 'ACK'
      });
      const finC = seg(ackFinS.tFin, 'cliente', 'servidor', {
        seq: seqDatos + datos.length, ack: ackDatos + respuesta.length + 1, banderas: { FIN: true, ACK: true }, etiqueta: 'FIN'
      });
      llamar(ackFinS.tFin, 'cliente', 'c-close', 'fin', 'close(): el cliente cierra el suyo.');
      seg(finC.tFin, 'servidor', 'cliente', {
        seq: ackDatos + respuesta.length + 1, ack: seqDatos + datos.length + 1, banderas: { ACK: true }, etiqueta: 'ACK'
      });
      resultado.comentario = `El servidor armó el mensaje en ${lecturas.length} lecturas de ${p.buff} bytes y respondió. El "\\n" que cerró el mensaje lo pusieron los programas: TCP solo movió bytes.`;
    }

    llamadas.sort((a, b) => a.t - b.t);
    red.notas.sort((a, b) => a.t - b.t);
    return { modulo: 1, params: p, red, viajes: red.viajes, notas: red.notas, llamadas, resultado, tFin: red.tFinal() + 200 };
  }

  function pduTexto(texto, marcador) {
    const bytes = N.textoABytes(texto + (marcador ? '\n' : ''));
    return {
      capa: 'aplicacion', protocolo: 'Mensaje', bytes,
      resumen: `${bytes.length} bytes`,
      campos: [N.campo('Mensaje', bytes.length * 8, marcador ? `"${texto}\\n"` : `"${texto}"`, marcador ? 'El último byte (0x0A) es la marca de fin acordada por la aplicación.' : null)]
    };
  }

  function preguntasM1Tcp(entrada) {
    const p = normalizarM1Tcp(entrada);
    return [
      {
        id: 'lecturas',
        texto: `El servidor llama a recv(${p.buff}) hasta poder dar el mensaje por completo. ¿Cuántas llamadas necesita?`,
        opciones: [
          { valor: 1, etiqueta: '1 lectura' },
          { valor: 3, etiqueta: '3 lecturas' },
          { valor: 9, etiqueta: '9 lecturas' },
          { valor: 'nunca', etiqueta: 'No lo logra: falta la marca de fin' }
        ]
      },
      {
        id: 'responde',
        texto: '¿El cliente llega a imprimir la respuesta del servidor?',
        opciones: [
          { valor: true, etiqueta: 'Sí' },
          { valor: false, etiqueta: 'No: se queda esperando' }
        ]
      }
    ];
  }

  function respuestasM1Tcp(sim) {
    const r = sim.resultado;
    return { lecturas: r.completo ? r.lecturas : 'nunca', responde: r.responde };
  }

  Object.assign(N, {
    PARAMS_M1_TCP, MENSAJE_M1_TCP: MENSAJE, BUFFERS_M1_TCP: BUFFERS,
    normalizarM1Tcp, simularM1Tcp, preguntasM1Tcp, respuestasM1Tcp, codigoM1Tcp, lecturasDe
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
