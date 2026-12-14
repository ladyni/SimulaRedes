/* Módulo 2 — Capa de aplicación: HTTP/1.1 y DNS.
   HTTP: la línea vacía separa los encabezados del cuerpo, y Content-Length dice
   cuántos bytes trae el cuerpo. Si no han llegado todos, hay que leer de nuevo.
   DNS: la consulta del curso (example.com, ID 0) viaja por UDP al puerto 53 y
   vuelve con el registro A, el nombre comprimido y los flags bit a bit. */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const PUERTO_HTTP = 49152;
  const PUERTO_DNS = 53000;
  const RUTAS = ['/', '/estilos.css', '/logo.png', '/no-existe'];

  const PARAMS_HTTP = { ruta: '/', metodo: 'GET', host: true, connection: 'close', cachesPobladas: true };
  const PARAMS_DNS = { tipo: 1, rd: false, cachesPobladas: false };

  function normalizarHttp(entrada = {}) {
    const p = { ...PARAMS_HTTP, ...entrada };
    p.ruta = RUTAS.includes(p.ruta) ? p.ruta : '/';
    p.metodo = ['GET', 'HEAD'].includes(p.metodo) ? p.metodo : 'GET';
    p.host = p.host === true || p.host === 'si';
    p.connection = p.connection === 'keep-alive' ? 'keep-alive' : 'close';
    p.cachesPobladas = entrada.cachesPobladas === undefined ? true : !!p.cachesPobladas;
    return p;
  }

  function normalizarDns(entrada = {}) {
    const p = { ...PARAMS_DNS, ...entrada };
    p.tipo = Number(p.tipo) === 28 ? 28 : 1;
    p.rd = p.rd === true || p.rd === 'si';
    p.cachesPobladas = !!p.cachesPobladas;
    return p;
  }

  function pduHttp(bytes, titulo) {
    return (desde, hasta) => N.armarPduHttp({ bytes, desde, hasta, total: bytes.length, titulo });
  }

  function simularHttp(entrada) {
    const p = normalizarHttp(entrada);
    const red = new N.Red({ cachesPobladas: p.cachesPobladas });
    const peticion = { metodo: p.metodo, ruta: p.ruta, host: p.host, connection: p.connection };
    const bytesPeticion = N.serializarPeticion(peticion);
    const respuesta = N.responderHttp(bytesPeticion);

    const hs = red.handshake(0, 'cliente', 'servidor', PUERTO_HTTP, 80, 1000, 7000);
    red.nota(0, `TCP conecta con el puerto 80 antes de que exista ningún byte de HTTP. Saludo en tres pasos.`, 'info', hs.syn);

    const req = red.flujo(hs.t + 40, 'cliente', 'servidor', PUERTO_HTTP, 80, hs.seqOrigen, hs.seqDestino,
      bytesPeticion, 'petición', pduHttp(bytesPeticion, `${p.metodo} ${p.ruta}`));
    red.nota(hs.t + 40, `La petición lleva ${bytesPeticion.length} bytes y termina en la línea vacía. No tiene cuerpo, así que no lleva Content-Length.`, 'envio', req.viajes[0]);

    const resp = red.flujo(req.t + 40, 'servidor', 'cliente', 80, PUERTO_HTTP, hs.seqDestino, req.seq,
      respuesta.bytes, 'respuesta', pduHttp(respuesta.bytes, `${respuesta.codigo} ${respuesta.frase}`));

    const segmentos = resp.viajes.filter(v => v.desde === 'servidor');
    let recibido = 0;
    segmentos.forEach((v, i) => {
      recibido += v.transporte.datos.length;
      const cabezales = Math.min(recibido, respuesta.cabecera.length);
      const cuerpo = Math.max(0, recibido - respuesta.cabecera.length);
      const texto = recibido < respuesta.cabecera.length
        ? `van ${cabezales} bytes y la línea vacía todavía no aparece: aún no se sabe cuánto mide el cuerpo.`
        : p.metodo === 'HEAD'
          ? `encabezados completos. Content-Length anuncia ${respuesta.largoCuerpoAnunciado} bytes, pero HEAD no envía cuerpo: no hay nada más que leer.`
          : `del cuerpo van ${cuerpo} de ${respuesta.largoCuerpoAnunciado} bytes que anuncia Content-Length.`;
      red.nota(v.tFin, `Segmento ${i + 1} de ${segmentos.length}: ${texto}`, cuerpo >= respuesta.largoCuerpoAnunciado || p.metodo === 'HEAD' ? 'ok' : 'envio', v);
    });

    if (respuesta.cierra) {
      red.cierre(resp.t + 40, 'servidor', 'cliente', 80, PUERTO_HTTP, resp.seq, req.seq);
      red.nota(resp.t + 40, 'Connection: close. El servidor cierra la conexión TCP al terminar la respuesta.', 'info');
    } else {
      red.nota(resp.t, 'Connection: keep-alive. La conexión queda abierta: otra petición puede usarla sin repetir el saludo.', 'info');
    }

    const decidio = { host: 'la falta de Host', ruta: 'la ruta pedida' }[respuesta.decidio];
    red.nota(resp.t, `Respuesta ${respuesta.codigo} ${respuesta.frase}. La decidió ${decidio}.`, respuesta.codigo === 200 ? 'ok' : 'fallo');

    red.notas.sort((a, b) => a.t - b.t);
    return {
      modulo: 2,
      params: p,
      red,
      viajes: red.viajes,
      notas: red.notas,
      llamadas: [],
      resultado: {
        codigo: respuesta.codigo,
        segmentos: segmentos.length,
        bytes: respuesta.bytes.length,
        cuerpoAnunciado: respuesta.largoCuerpoAnunciado,
        comentario: comentarioHttp(p, respuesta, segmentos.length)
      },
      tFin: red.tFinal() + 200
    };
  }

  function comentarioHttp(p, respuesta, segmentos) {
    const recurso = N.RECURSOS[p.ruta];
    const tipo = recurso && recurso.tipo ? recurso.tipo : 'text/html';
    if (respuesta.codigo === 400) {
      return 'Sin Host el servidor no sabe qué sitio se le pide y responde 400. La conexión se cierra.';
    }
    if (respuesta.codigo === 404) {
      return 'La ruta no existe. Ningún encabezado lo arregla: el error está en la primera línea.';
    }
    const lectura = segmentos === 1
      ? 'La respuesta completa cabe en un segmento.'
      : `La respuesta viaja en ${segmentos} segmentos. Al terminar el primero el cliente ya leyó el Content-Length y sabe cuántos bytes le faltan.`;
    const head = p.metodo === 'HEAD'
      ? ` HEAD anuncia ${respuesta.largoCuerpoAnunciado} bytes en Content-Length, pero no envía el cuerpo.`
      : '';
    return `200 OK, Content-Type: ${tipo}. ${lectura}${head}`;
  }

  function preguntasHttp() {
    return [
      {
        id: 'codigo',
        texto: '¿Qué código de estado responde el servidor?',
        opciones: [
          { valor: 200, etiqueta: '200 OK' },
          { valor: 400, etiqueta: '400 Bad Request' },
          { valor: 404, etiqueta: '404 Not Found' }
        ]
      },
      {
        id: 'segmentos',
        texto: '¿En cuántos segmentos TCP viaja la respuesta completa?',
        opciones: [1, 2, 3].map(n => ({ valor: n, etiqueta: `${n} segmento${n > 1 ? 's' : ''}` }))
      }
    ];
  }

  function respuestasHttp(sim) {
    return { codigo: sim.resultado.codigo, segmentos: sim.resultado.segmentos };
  }

  function simularDns(entrada) {
    const p = normalizarDns(entrada);
    const red = new N.Red({ cachesPobladas: p.cachesPobladas });
    const ejemplo = N.DNS_EJEMPLO;
    const consulta = N.armarDns({ id: 0, nombre: ejemplo.nombre, tipo: p.tipo, rd: p.rd });
    const registros = p.tipo === 1 ? [{ tipo: 1, ip: ejemplo.ip, ttl: ejemplo.ttl }] : [];
    const respuesta = N.armarDns({
      id: 0, nombre: ejemplo.nombre, tipo: p.tipo, rd: p.rd,
      respuesta: { ra: true, registros }
    });

    const q = red.enviarUdp({
      t: 0, desde: 'cliente', hasta: 'dns', puertoOrigen: PUERTO_DNS, puertoDestino: 53,
      datos: consulta.bytes, etiqueta: 'consulta', aplicacion: consulta
    });
    red.nota(0, `Consulta de ${consulta.bytes.length} bytes por UDP al puerto 53. ID=0, RD=${p.rd ? 1 : 0}, QTYPE=${p.tipo === 1 ? 'A' : 'AAAA'}.`, 'envio', q);

    const r = red.enviarUdp({
      t: q.tFin + 40, desde: 'dns', hasta: 'cliente', puertoOrigen: 53, puertoDestino: PUERTO_DNS,
      datos: respuesta.bytes, etiqueta: 'respuesta', aplicacion: respuesta
    });
    red.nota(q.tFin + 40, `Respuesta de ${respuesta.bytes.length} bytes. Flags ${N.hex(respuesta.flags, 4)}: QR=1, AA=0, RD=${p.rd ? 1 : 0}, RA=1, RCODE=0. Answer trae ${registros.length} registro(s).`, 'ok', r);

    red.notas.sort((a, b) => a.t - b.t);
    return {
      modulo: 2,
      params: p,
      red,
      viajes: red.viajes,
      notas: red.notas,
      llamadas: [],
      resultado: {
        flags: respuesta.flags,
        registros: registros.length,
        comentario: p.tipo === 1
          ? `El registro A responde ${ejemplo.ip}. Su NAME no repite el nombre: es un puntero (0xC00C) al byte 12 del mensaje, donde empieza example.com. El TTL de ${ejemplo.ttl} segundos (0x184C) dice cuánto puede guardarse en caché.`
          : 'No hay registro AAAA para example.com, así que Answer llega vacío y RCODE queda en 0: no es un error, es una respuesta sin datos.'
      },
      tFin: red.tFinal() + 200
    };
  }

  function preguntasDns() {
    return [
      {
        id: 'flags',
        texto: '¿Qué valor hexadecimal tiene el campo de flags de la respuesta?',
        opciones: [
          { valor: 0x8080, etiqueta: '0x8080' },
          { valor: 0x8180, etiqueta: '0x8180' }
        ]
      },
      {
        id: 'registros',
        texto: '¿Cuántos registros trae la sección Answer?',
        opciones: [
          { valor: 1, etiqueta: '1 (la dirección)' },
          { valor: 0, etiqueta: 'Ninguno' }
        ]
      }
    ];
  }

  function respuestasDns(sim) {
    return { flags: sim.resultado.flags, registros: sim.resultado.registros };
  }

  Object.assign(N, {
    PARAMS_HTTP, PARAMS_DNS, RUTAS_HTTP: RUTAS,
    normalizarHttp, simularHttp, preguntasHttp, respuestasHttp,
    normalizarDns, simularDns, preguntasDns, respuestasDns
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
