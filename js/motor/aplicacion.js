/* Capa de aplicación: DNS (RFC 1035) y HTTP/1.1 (RFC 9110 y 9112).
   El servidor HTTP no recibe un objeto: recibe los bytes que llegaron por
   TCP, los parsea y decide sobre lo parseado. */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

/* ---------- DNS (RFC 1035), con el ejemplo del curso ----------
   La consulta del curso pide example.com con ID 0 y RD=0, y el resolver
   responde con flags 0x8080 y el registro A 93.184.216.34. */

const DNS_EJEMPLO = { nombre: 'example.com', ip: '93.184.216.34', ttl: 0x184c };

function nombreABytes(nombre) {
  const bytes = [];
  nombre.split('.').forEach(etiqueta => {
    bytes.push(etiqueta.length, ...N.textoABytes(etiqueta));
  });
  bytes.push(0);
  return bytes;
}

/* QR(1) Opcode(4) AA(1) TC(1) RD(1) RA(1) Z(3) RCODE(4), como bits sueltos. */
function camposFlags(flags) {
  const bit = (desplaza, largo) => (flags >>> desplaza) & ((1 << largo) - 1);
  return [
    N.campo('QR', 1, bit(15, 1), bit(15, 1) ? 'Es una respuesta.' : 'Es una consulta.'),
    N.campo('Opcode', 4, bit(11, 4).toString(2).padStart(4, '0'), '0000: consulta estándar.'),
    N.campo('AA', 1, bit(10, 1), bit(10, 1) ? 'El servidor es autoridad para el nombre.' : 'Este servidor no es autoridad para el nombre.'),
    N.campo('TC', 1, bit(9, 1), '0: el mensaje no viene truncado.'),
    N.campo('RD', 1, bit(8, 1), bit(8, 1) ? 'Se pidió recursión.' : 'No se pidió recursión.'),
    N.campo('RA', 1, bit(7, 1), bit(7, 1) ? 'El servidor acepta consultas recursivas.' : 'El servidor no ofrece recursión.'),
    N.campo('Z', 3, bit(4, 3).toString(2).padStart(3, '0'), 'Reservado: siempre 0.'),
    N.campo('RCODE', 4, bit(0, 4), bit(0, 4) === 0 ? 'Sin error.' : 'Código de error ' + bit(0, 4) + '.')
  ];
}

function armarDns({ id = 0, nombre, tipo = 1, rd = false, respuesta = null }) {
  const conRespuesta = respuesta !== null && respuesta.registros.length > 0;
  const flags = (respuesta ? 0x8000 : 0) | (rd ? 0x0100 : 0) | (respuesta && respuesta.ra ? 0x0080 : 0);
  const qname = nombreABytes(nombre);
  const pregunta = [...qname, ...N.u16(tipo), ...N.u16(1)];
  const ancount = respuesta ? respuesta.registros.length : 0;
  const bytes = [
    ...N.u16(id), ...N.u16(flags), ...N.u16(1), ...N.u16(ancount), 0, 0, 0, 0,
    ...pregunta
  ];

  const campos = [
    N.campo('ID', 16, N.hex(id, 4), respuesta ? 'El mismo ID de la consulta: así el cliente las empareja.' : 'En el ejemplo del curso se usa 0.'),
    N.campo('Flags', 16, N.hex(flags, 4)),
    ...camposFlags(flags),
    N.campo('QDCOUNT', 16, '1', 'Una consulta por mensaje.'),
    N.campo('ANCOUNT', 16, String(ancount)),
    N.campo('NSCOUNT', 16, '0', 'Sin registros de autoridad.'),
    N.campo('ARCOUNT', 16, '0', 'Sin registros adicionales.'),
    N.campo('QNAME', qname.length * 8, N.aHex(qname), 'Cada etiqueta va precedida de su largo. El byte 00 cierra el nombre.'),
    N.campo('QTYPE', 16, String(tipo), tipo === 1 ? 'A: dirección IPv4.' : 'AAAA: dirección IPv6.'),
    N.campo('QCLASS', 16, '1', 'IN: Internet.')
  ];

  if (respuesta) {
    respuesta.registros.forEach(r => {
      const rdata = N.ipABytes(r.ip);
      const registro = [0xc0, 0x0c, ...N.u16(r.tipo), ...N.u16(1), ...N.u32(r.ttl), ...N.u16(rdata.length), ...rdata];
      bytes.push(...registro);
      campos.push(
        N.campo('NAME', 16, '0xC00C', 'Puntero comprimido: los dos primeros bits valen 11 y el offset es 12, el inicio de QNAME.'),
        N.campo('TYPE', 16, String(r.tipo), 'A (address).'),
        N.campo('CLASS', 16, '1', 'IN.'),
        N.campo('TTL', 32, `${r.ttl} s`, 'Segundos que el registro puede guardarse en caché. 0x184C = 6220.'),
        N.campo('RDLENGTH', 16, String(rdata.length), 'Bytes de RDATA: 4 para una IPv4.'),
        N.campo('RDATA', rdata.length * 8, `${r.ip} (${N.aHex(rdata)})`)
      );
    });
  }

  return {
    capa: 'aplicacion',
    protocolo: 'DNS',
    id, nombre, tipo, flags, bytes,
    resumen: conRespuesta ? `${nombre} → ${respuesta.registros[0].ip}` : `¿${tipo === 1 ? 'A' : 'AAAA'} de ${nombre}?`,
    campos
  };
}

  /* ---------- HTTP ---------- */

  const CRLF = '\r\n';
  const SITIO = 'www.example.com';

  const HTML_EJEMPLO = [
    '<html>',
    '  <head>',
    '    <title>An Example</title>',
    '  </head>',
    '  <body>',
    '    <p> Hello World, this is a very simple HTML document.</p>',
    '  </body>',
    '</html>'
  ].join('\n');

  const CSS_EJEMPLO = Array.from({ length: 44 },
    (_, i) => `.regla-${String(i).padStart(2, '0')} { margin: ${i}px; color: #22303f; }`).join('\n');

  /* Cuerpo binario determinista: firma PNG y luego bytes pseudoaleatorios. */
  function bytesPng(largo) {
    const firma = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const bytes = firma.slice();
    let semilla = 20260827;
    while (bytes.length < largo) {
      semilla = (semilla * 1103515245 + 12345) >>> 0;
      bytes.push((semilla >>> 16) & 0xff);
    }
    return bytes;
  }

  const RECURSOS = {
    '/': { etiqueta: 'Página HTML del ejemplo', tipo: 'text/html; charset=UTF-8', cuerpo: N.textoABytes(HTML_EJEMPLO), texto: HTML_EJEMPLO },
    '/estilos.css': { etiqueta: 'Hoja de estilos', tipo: 'text/css', cuerpo: N.textoABytes(CSS_EJEMPLO), texto: CSS_EJEMPLO },
    '/logo.png': { etiqueta: 'Imagen PNG', tipo: 'image/png', cuerpo: bytesPng(3800), texto: null },
    '/no-existe': { etiqueta: 'Ruta que no existe', ausente: true }
  };

  const CODIGOS_HTTP = { 200: 'OK', 400: 'Bad Request', 404: 'Not Found' };

  /* Los encabezados del ejemplo del módulo 2. User-Agent y Cookie viajan, pero
     este servidor no los usa: enviar un encabezado no garantiza un efecto. */
  function lineasPeticion({ metodo, ruta, host, connection }) {
    const lineas = [`${metodo} ${ruta} HTTP/1.1`];
    if (host) lineas.push(`Host: ${SITIO}`);
    lineas.push('User-Agent: Mosaic/1.0');
    lineas.push('Cookie: PHPSESSID=298zf09hf012fh2');
    lineas.push(`Connection: ${connection}`);
    return lineas;
  }

  function serializarPeticion(peticion) {
    return N.textoABytes(lineasPeticion(peticion).join(CRLF) + CRLF + CRLF);
  }

  const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

  function parsearPeticion(bytes) {
    const texto = N.bytesATexto(bytes);
    const fin = texto.indexOf(CRLF + CRLF);
    if (fin === -1) return { error: 'falta la línea vacía que cierra los encabezados' };
    const [inicio, ...lineas] = texto.slice(0, fin).split(CRLF);
    const partes = inicio.split(' ');
    if (partes.length !== 3 || !TOKEN.test(partes[0]) || !partes[1].startsWith('/') || partes[2] !== 'HTTP/1.1') {
      return { error: `línea de petición mal formada: "${inicio}"` };
    }
    const encabezados = [];
    for (const linea of lineas) {
      const dosPuntos = linea.indexOf(':');
      const nombre = linea.slice(0, dosPuntos);
      if (dosPuntos <= 0 || !TOKEN.test(nombre)) return { error: `encabezado mal formado: "${linea}"` };
      encabezados.push({ nombre, valor: linea.slice(dosPuntos + 1).trim() });
    }
    const valor = n => {
      const h = encabezados.find(e => e.nombre.toLowerCase() === n);
      return h ? h.valor : null;
    };
    return { metodo: partes[0], ruta: partes[1], encabezados, valor };
  }

  const FECHA = 'Mon, 23 May 2005 22:38:34 GMT';
  const SERVIDOR = 'Apache/1.3.3.7 (Unix) (Red-Hat/Linux)';

  function paginaError(codigo) {
    return N.textoABytes(`<html><body><h1>${codigo} ${CODIGOS_HTTP[codigo]}</h1></body></html>`);
  }

  /* Responde a los bytes recibidos. Devuelve también qué decidió la respuesta,
     para poder explicarla. */
  function responderHttp(bytesPeticion) {
    const p = parsearPeticion(bytesPeticion);
    if (p.error) throw new Error('El cliente armó un mensaje inválido: ' + p.error);

    const pideCerrar = (p.valor('connection') || '').toLowerCase() === 'close';
    let codigo, cuerpo, tipo, extra = [], decidio, cierra = pideCerrar;
    const recurso = RECURSOS[p.ruta];

    if (p.valor('host') === null) {
      codigo = 400; cuerpo = paginaError(400); tipo = 'text/html'; decidio = 'host';
      cierra = true;
    } else if (!recurso || recurso.ausente) {
      codigo = 404; cuerpo = paginaError(404); tipo = 'text/html'; decidio = 'ruta';
    } else {
      codigo = 200; cuerpo = recurso.cuerpo; tipo = recurso.tipo; decidio = 'ruta';
      extra = [
        ['Last-Modified', 'Wed, 08 Jan 2003 23:11:55 GMT'],
        ['ETag', '"3f80f-1b6-3e1cb03b"'],
        ['Accept-Ranges', 'bytes']
      ];
    }

    const encabezados = [
      ['Date', FECHA],
      ['Content-Type', tipo],
      ['Content-Length', String(cuerpo.length)],
      ...extra,
      ['Server', SERVIDOR],
      ['Connection', cierra ? 'close' : 'keep-alive']
    ];
    const lineas = [`HTTP/1.1 ${codigo} ${CODIGOS_HTTP[codigo]}`, ...encabezados.map(([n, v]) => `${n}: ${v}`)];
    const cabecera = N.textoABytes(lineas.join(CRLF) + CRLF + CRLF);
    /* HEAD recibe los mismos encabezados que GET, incluido Content-Length, pero sin cuerpo. */
    const cuerpoEnviado = p.metodo === 'HEAD' ? [] : cuerpo;

    return {
      codigo,
      frase: CODIGOS_HTTP[codigo],
      lineas,
      cabecera,
      cuerpo: cuerpoEnviado,
      largoCuerpoAnunciado: cuerpo.length,
      bytes: cabecera.concat(cuerpoEnviado),
      cierra,
      decidio,
      metodo: p.metodo,
      ruta: p.ruta,
      textoCuerpo: recurso && recurso.texto !== undefined && codigo === 200 ? recurso.texto : N.bytesATexto(cuerpo)
    };
  }

  function armarPduHttp({ bytes, desde, hasta, total, titulo }) {
    const trozo = bytes.slice(desde, hasta);
    return {
      capa: 'aplicacion',
      protocolo: 'HTTP',
      bytes: trozo,
      desde, hasta, total,
      resumen: total > trozo.length ? `${titulo}: bytes ${desde}–${hasta - 1} de ${total}` : `${titulo} (${total} bytes)`,
      campos: [
        N.campo('Mensaje', trozo.length * 8, titulo),
        N.campo('Fragmento', trozo.length * 8, `bytes ${desde} a ${hasta - 1} de ${total}`,
          total > trozo.length ? 'HTTP no sabe de segmentos: TCP corta el flujo de bytes según el MSS.' : 'Cabe completo en un segmento.')
      ]
    };
  }

  Object.assign(N, {
    armarDns, DNS_EJEMPLO, SITIO, CRLF, RECURSOS, CODIGOS_HTTP, HTML_EJEMPLO,
    lineasPeticion, serializarPeticion, parsearPeticion, responderHttp, armarPduHttp
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
