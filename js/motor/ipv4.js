/* IPv4 (RFC 791) e ICMP (RFC 792). */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const PROTOCOLO = { ICMP: 1, TCP: 6, UDP: 17 };
  const NOMBRE_PROTOCOLO = { 1: 'ICMP', 6: 'TCP', 17: 'UDP' };
  const TTL_INICIAL = 64;

  function armarIpv4({ origen, destino, protocolo, ttl = TTL_INICIAL, identificacion = 0, carga }) {
    if (!Number.isInteger(ttl) || ttl < 0 || ttl > 255) throw new Error(`TTL fuera de rango: ${ttl}`);
    const total = 20 + carga.length;
    if (total > 65535) throw new Error(`Total Length excede 65535: ${total}`);
    const cabecera = [
      0x45, 0x00, ...N.u16(total),
      ...N.u16(identificacion), ...N.u16(0x4000),
      ttl, protocolo, 0, 0,
      ...N.ipABytes(origen), ...N.ipABytes(destino)
    ];
    const checksum = N.checksum16(cabecera);
    cabecera[10] = checksum >>> 8;
    cabecera[11] = checksum & 0xff;
    const nombre = NOMBRE_PROTOCOLO[protocolo];

    return {
      capa: 'internet',
      protocolo: 'IPv4',
      origen, destino, ttl, identificacion, checksum, cabecera, carga,
      numeroProtocolo: protocolo,
      totalLength: total,
      bytes: cabecera.concat(carga),
      resumen: `${origen} → ${destino} · TTL ${ttl}`,
      campos: [
        N.campo('Version', 4, '4'),
        N.campo('IHL', 4, '5', '5 palabras de 32 bits: cabecera de 20 bytes, sin opciones.'),
        N.campo('DSCP / ECN', 8, '0x00'),
        N.campo('Total Length', 16, total, `20 de cabecera + ${carga.length} de ${nombre}.`),
        N.campo('Identification', 16, N.hex(identificacion, 4)),
        N.campo('Flags', 3, 'DF=1 MF=0', 'No fragmentar: cabe en la MTU de cada enlace.'),
        N.campo('Fragment Offset', 13, '0'),
        N.campo('TTL', 8, ttl, 'Cada router le resta 1. Si llega a 0, el paquete se descarta.'),
        N.campo('Protocol', 8, `${protocolo} (${nombre})`),
        N.campo('Header Checksum', 16, N.hex(checksum, 4), 'Cubre solo la cabecera; se recalcula en cada salto porque el TTL cambia.'),
        N.campo('Dirección origen', 32, origen, N.esPrivada(origen) ? 'Privada (RFC 1918).' : 'Pública.'),
        N.campo('Dirección destino', 32, destino, N.esPrivada(destino) ? 'Privada (RFC 1918).' : 'Pública.')
      ]
    };
  }

  /* Lo que hace un router con el paquete: el mismo contenido, un TTL menos y
     un checksum nuevo. Devuelve null si el TTL se agota. */
  function reenviarIpv4(paquete) {
    if (paquete.ttl <= 1) return null;
    return armarIpv4({
      origen: paquete.origen,
      destino: paquete.destino,
      protocolo: paquete.numeroProtocolo,
      ttl: paquete.ttl - 1,
      identificacion: paquete.identificacion,
      carga: paquete.carga
    });
  }

  const ICMP_TIPOS = {
    '3/3': { nombre: 'Destination Unreachable', codigo: 'Port Unreachable' },
    '11/0': { nombre: 'Time Exceeded', codigo: 'TTL exceeded in transit' }
  };

  /* Un mensaje de error ICMP lleva la cabecera IP original y los primeros 8
     bytes de su carga: con eso el emisor sabe qué datagrama falló. */
  function armarIcmp({ tipo, codigo, original }) {
    const citado = original.cabecera.concat(original.carga.slice(0, 8));
    const bytes = [tipo, codigo, 0, 0, 0, 0, 0, 0, ...citado];
    const checksum = N.checksum16(bytes);
    bytes[2] = checksum >>> 8;
    bytes[3] = checksum & 0xff;
    const info = ICMP_TIPOS[`${tipo}/${codigo}`];
    return {
      capa: 'internet',
      protocolo: 'ICMP',
      tipo, codigo, checksum, bytes,
      resumen: `${info.nombre}: ${info.codigo}`,
      campos: [
        N.campo('Type', 8, `${tipo} (${info.nombre})`),
        N.campo('Code', 8, `${codigo} (${info.codigo})`),
        N.campo('Checksum', 16, N.hex(checksum, 4)),
        N.campo('Sin uso', 32, '0'),
        N.campo('Datagrama original', citado.length * 8, `${citado.length} bytes`,
          'Cabecera IP original + 8 bytes de su carga (los puertos UDP).')
      ]
    };
  }

  Object.assign(N, { PROTOCOLO, NOMBRE_PROTOCOLO, TTL_INICIAL, armarIpv4, reenviarIpv4, armarIcmp });
})(typeof globalThis !== 'undefined' ? globalThis : window);
