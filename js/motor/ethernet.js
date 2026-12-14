/* Ethernet II (IEEE 802.3) y ARP (RFC 826). */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const ETHERTYPE = { IPV4: 0x0800, ARP: 0x0806 };
  const MTU = 1500;
  const CARGA_MINIMA = 46;

  function armarTrama({ macDestino, macOrigen, etherType, carga }) {
    if (carga.length > MTU) {
      throw new Error(`La carga (${carga.length} bytes) excede la MTU de ${MTU} bytes`);
    }
    const relleno = Math.max(0, CARGA_MINIMA - carga.length);
    const sinFcs = [...N.macABytes(macDestino), ...N.macABytes(macOrigen), ...N.u16(etherType), ...carga];
    for (let i = 0; i < relleno; i++) sinFcs.push(0);
    const fcs = N.crc32(sinFcs);
    /* El FCS viaja con el byte menos significativo primero. */
    const bytes = sinFcs.concat([fcs & 0xff, (fcs >>> 8) & 0xff, (fcs >>> 16) & 0xff, (fcs >>> 24) & 0xff]);
    const difusion = macDestino === N.MAC_DIFUSION;

    return {
      capa: 'acceso',
      protocolo: 'Ethernet II',
      macDestino, macOrigen, etherType, relleno, fcs, bytes,
      largoCarga: carga.length,
      resumen: `${macOrigen} → ${difusion ? 'difusión' : macDestino}`,
      campos: [
        N.campo('MAC destino', 48, macDestino,
          difusion ? 'Difusión: la leen todos los equipos del enlace.' : 'La MAC del siguiente salto, no la del destino final.'),
        N.campo('MAC origen', 48, macOrigen, 'La interfaz que transmite en este enlace.'),
        N.campo('EtherType', 16, `${N.hex(etherType, 4)} (${etherType === ETHERTYPE.IPV4 ? 'IPv4' : 'ARP'})`),
        N.campo('Carga útil', (carga.length + relleno) * 8,
          `${carga.length} bytes` + (relleno ? ` + ${relleno} de relleno` : ''),
          relleno ? 'Ethernet exige al menos 46 bytes de carga; el resto se rellena con ceros.' : null),
        N.campo('FCS (CRC-32)', 32, N.hex(fcs, 8), 'El receptor lo recalcula: si no coincide, descarta la trama.')
      ]
    };
  }

  function armarArp({ operacion, macEmisor, ipEmisor, macObjetivo, ipObjetivo }) {
    const bytes = [
      ...N.u16(1), ...N.u16(ETHERTYPE.IPV4), 6, 4, ...N.u16(operacion),
      ...N.macABytes(macEmisor), ...N.ipABytes(ipEmisor),
      ...N.macABytes(macObjetivo), ...N.ipABytes(ipObjetivo)
    ];
    const pregunta = operacion === 1;
    return {
      capa: 'internet',
      protocolo: 'ARP',
      operacion, macEmisor, ipEmisor, macObjetivo, ipObjetivo, bytes,
      resumen: pregunta ? `¿Quién tiene ${ipObjetivo}? Responder a ${ipEmisor}` : `${ipEmisor} está en ${macEmisor}`,
      campos: [
        N.campo('Hardware type', 16, '1 (Ethernet)'),
        N.campo('Protocol type', 16, '0x0800 (IPv4)'),
        N.campo('Hardware size', 8, '6'),
        N.campo('Protocol size', 8, '4'),
        N.campo('Opcode', 16, pregunta ? '1 (request)' : '2 (reply)'),
        N.campo('MAC emisor', 48, macEmisor),
        N.campo('IP emisor', 32, ipEmisor),
        N.campo('MAC objetivo', 48, macObjetivo, pregunta ? 'En ceros: es justamente lo que se pregunta.' : null),
        N.campo('IP objetivo', 32, ipObjetivo)
      ]
    };
  }

  Object.assign(N, { ETHERTYPE, MTU, CARGA_MINIMA, armarTrama, armarArp });
})(typeof globalThis !== 'undefined' ? globalThis : window);
