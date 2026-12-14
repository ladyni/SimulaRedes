/* Módulo 3 — Protocolos de transporte: TCP y UDP.
   El mismo bloque de datos viaja de las dos formas. TCP abre la conexión con el
   saludo de tres pasos, numera bytes y confirma cada segmento antes de enviar
   el siguiente (stop-and-wait); si uno se pierde, el temporizador lo repite.
   UDP manda datagramas independientes, sin saludo ni confirmación: lo que se
   pierde no lo repite nadie.
   El temporizador y los tiempos de viaje son ilustrativos. */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const PUERTO_CLIENTE = 49152;
  const ISN_CLIENTE = 1000;
  const ISN_SERVIDOR = 5000;
  /* Más largo que un viaje de ida y vuelta, para que solo venza cuando el ACK
     realmente no llega. Unidades de simulación, no milisegundos reales. */
  const RTO = 8000;
  const CANTIDAD = 3;

  const PARAMS_M3 = { transporte: 'tcp', perdida: 'ninguna', cachesPobladas: true };

  function normalizarM3(entrada = {}) {
    const p = { ...PARAMS_M3, ...entrada };
    p.transporte = p.transporte === 'udp' ? 'udp' : 'tcp';
    p.perdida = ['1', '2', '3'].includes(String(p.perdida)) ? Number(p.perdida) - 1 : null;
    p.cachesPobladas = entrada.cachesPobladas === undefined ? true : !!p.cachesPobladas;
    return p;
  }

  /* 3000 bytes exactos: dos segmentos llenos y uno de 80 bytes. */
  function cargaM3() {
    const bytes = [];
    for (let i = 0; i < 3000; i++) bytes.push(97 + (i % 26));
    return bytes;
  }

  function trozosDe(carga) {
    const trozos = [];
    for (let i = 0; i < carga.length; i += N.MSS) trozos.push(carga.slice(i, i + N.MSS));
    return trozos;
  }

  function pduDe(trozo, inicio, total) {
    return {
      capa: 'aplicacion', protocolo: 'Datos', bytes: trozo,
      resumen: `bytes ${inicio}–${inicio + trozo.length - 1} de ${total}`,
      campos: [N.campo('Datos', trozo.length * 8, `${trozo.length} bytes`, `Parte del bloque de ${total} bytes.`)]
    };
  }

  function simularM3(entrada) {
    const p = normalizarM3(entrada);
    const red = new N.Red({ cachesPobladas: p.cachesPobladas });
    const carga = cargaM3();
    const trozos = trozosDe(carga);
    const resultado = { transporte: p.transporte, enviados: trozos.length, recibidos: 0, retransmisiones: 0, perdida: p.perdida };

    if (p.transporte === 'tcp') transferirTcp(red, trozos, carga.length, p, resultado);
    else transferirUdp(red, trozos, carga.length, p, resultado);

    resultado.comentario = comentario(p, resultado);
    red.notas.sort((a, b) => a.t - b.t);
    return { modulo: 3, params: p, red, viajes: red.viajes, notas: red.notas, llamadas: [], resultado, tFin: red.tFinal() + 200 };
  }

  function transferirTcp(red, trozos, total, p, resultado) {
    const hs = red.handshake(0, 'cliente', 'servidor', PUERTO_CLIENTE, 80, ISN_CLIENTE, ISN_SERVIDOR);
    red.nota(0, `Saludo de tres pasos. El cliente parte en Seq=${ISN_CLIENTE} y el servidor en Seq=${ISN_SERVIDOR}. Cada SYN consume un número.`, 'info', hs.syn);
    red.nota(hs.t, 'Conexión establecida. A partir de aquí los números de secuencia cuentan bytes de datos.', 'ok', hs.ack);

    let seq = hs.seqOrigen;
    let t = hs.t + 40;
    let inicio = 0;
    trozos.forEach((trozo, i) => {
      const ultimo = i === trozos.length - 1;
      let viaje = segmento(red, t, 'cliente', 'servidor', PUERTO_CLIENTE, 80, {
        seq, ack: hs.seqDestino, banderas: { ACK: true, PSH: ultimo }, datos: trozo,
        etiqueta: `datos ${i + 1}`, perder: p.perdida === i, aplicacion: pduDe(trozo, inicio, total)
      });
      red.nota(t, `Segmento ${i + 1}: Seq=${seq}, ${trozo.length} bytes. Stop-and-wait: el emisor no manda nada más hasta el ACK.`, 'envio', viaje);

      if (viaje.perdido) {
        red.nota(viaje.tFin, `El segmento ${i + 1} se pierde entre los routers. No vuelve ningún ACK.`, 'fallo', viaje);
        t += RTO;
        resultado.retransmisiones++;
        viaje = segmento(red, t, 'cliente', 'servidor', PUERTO_CLIENTE, 80, {
          seq, ack: hs.seqDestino, banderas: { ACK: true, PSH: ultimo }, datos: trozo,
          etiqueta: `retransmisión ${i + 1}`, aplicacion: pduDe(trozo, inicio, total)
        });
        red.nota(t, `Venció el temporizador. El emisor repite el segmento ${i + 1} con el mismo Seq=${seq}: para el destino es el mismo tramo de bytes, no uno nuevo.`, 'envio', viaje);
      }

      const confirmacion = segmento(red, viaje.tFin, 'servidor', 'cliente', 80, PUERTO_CLIENTE, {
        seq: hs.seqDestino, ack: seq + trozo.length, banderas: { ACK: true }, etiqueta: 'ACK'
      });
      red.nota(viaje.tFin, `Llega ACK=${seq + trozo.length}: el destino ya tiene todos los bytes anteriores a ese número. Recién ahora puede salir el segmento siguiente.`, 'ok', confirmacion);
      resultado.recibidos++;
      seq += trozo.length;
      inicio += trozo.length;
      t = confirmacion.tFin;
    });

    red.cierre(t + 40, 'cliente', 'servidor', PUERTO_CLIENTE, 80, seq, hs.seqDestino);
    red.nota(t + 40, 'Cierre en cuatro pasos: FIN, ACK, FIN, ACK. Cada FIN consume un número de secuencia.', 'info');
  }

  function transferirUdp(red, trozos, total, p, resultado) {
    let t = 0;
    let inicio = 0;
    red.nota(0, 'UDP no abre conexión: el primer datagrama sale sin saludo y sin saber si alguien escucha.', 'info');
    trozos.forEach((trozo, i) => {
      const viaje = red.enviarUdp({
        t, desde: 'cliente', hasta: 'servidor', puertoOrigen: PUERTO_CLIENTE, puertoDestino: 9000,
        datos: trozo, etiqueta: `datagrama ${i + 1}`, perder: p.perdida === i,
        aplicacion: pduDe(trozo, inicio, total)
      });
      if (viaje.perdido) {
        red.nota(viaje.tFin, `El datagrama ${i + 1} se pierde. UDP no lleva números de secuencia ni confirmaciones: nadie lo detecta y nadie lo repite.`, 'fallo', viaje);
      } else {
        resultado.recibidos++;
        red.nota(viaje.tFin, `El datagrama ${i + 1} llega (${trozo.length} bytes). El destino no confirma nada.`, 'ok', viaje);
      }
      inicio += trozo.length;
      t += 150;
    });
  }

  function segmento(red, t, desde, hasta, puertoOrigen, puertoDestino, opts) {
    const construido = N.armarTcp({
      puertoOrigen, puertoDestino, seq: opts.seq, ack: opts.ack, banderas: opts.banderas,
      datos: opts.datos || [], ipOrigen: N.ipDe(desde), ipDestino: N.ipDe(hasta)
    });
    return red.enviarTcp({
      t, desde, hasta, segmento: construido, etiqueta: opts.etiqueta,
      perder: !!opts.perder, aplicacion: opts.aplicacion || null
    });
  }

  function comentario(p, r) {
    if (p.transporte === 'udp') {
      return r.retransmisiones === 0 && r.recibidos === r.enviados
        ? `Llegaron los ${r.enviados} datagramas, sin saludo y sin que nadie confirmara.`
        : `Se perdieron ${r.enviados - r.recibidos} de ${r.enviados} datagramas y nadie los repitió. UDP no tiene forma de enterarse.`;
    }
    if (r.retransmisiones) {
      return `El segmento ${p.perdida + 1} se perdió y fue retransmitido con el mismo número de secuencia. La aplicación destino recibió los ${r.enviados} segmentos, una sola vez cada uno.`;
    }
    return `Los ${r.enviados} segmentos llegaron, cada uno confirmado antes de enviar el siguiente. Nunca hubo más de un segmento en vuelo.`;
  }

  function preguntasM3() {
    return [
      {
        id: 'recibidos',
        texto: '¿Cuántos de los 3 segmentos de datos recibe la aplicación de destino?',
        opciones: [
          { valor: 3, etiqueta: 'Los 3' },
          { valor: 2, etiqueta: 'Solo 2' }
        ]
      },
      {
        id: 'retransmite',
        texto: '¿El emisor vuelve a enviar algún segmento?',
        opciones: [
          { valor: true, etiqueta: 'Sí, retransmite' },
          { valor: false, etiqueta: 'No' }
        ]
      }
    ];
  }

  function respuestasM3(sim) {
    return { recibidos: sim.resultado.recibidos, retransmite: sim.resultado.retransmisiones > 0 };
  }

  Object.assign(N, {
    PARAMS_M3, RTO_M3: RTO, CANTIDAD_M3: CANTIDAD,
    normalizarM3, simularM3, preguntasM3, respuestasM3, cargaM3, trozosDe
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
