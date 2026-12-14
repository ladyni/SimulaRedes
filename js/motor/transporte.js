/* UDP (RFC 768) y TCP (RFC 9293). Los checksums se calculan sobre el
   pseudo-encabezado IP más el segmento, como exige cada RFC. */

(function (raiz) {
  'use strict';
  const N = raiz.NetEd;

  const MSS = N.MTU - 20 - 20;
  const PUERTOS_CONOCIDOS = { 22: 'SSH', 53: 'DNS', 80: 'HTTP', 443: 'HTTPS' };
  const EFIMERO_MIN = 49152;
  const EFIMERO_MAX = 65535;

  function pseudoEncabezado(ipOrigen, ipDestino, protocolo, largo) {
    return [...N.ipABytes(ipOrigen), ...N.ipABytes(ipDestino), 0, protocolo, ...N.u16(largo)];
  }

  function validarPuerto(p) {
    if (!Number.isInteger(p) || p < 1 || p > 65535) throw new Error(`Puerto fuera de rango: ${p}`);
  }

  function notaPuerto(p) {
    if (PUERTOS_CONOCIDOS[p]) return `Puerto bien conocido de ${PUERTOS_CONOCIDOS[p]}.`;
    if (p >= EFIMERO_MIN) return 'Puerto efímero: lo eligió el sistema operativo.';
    return null;
  }

  function armarUdp({ puertoOrigen, puertoDestino, datos, ipOrigen, ipDestino }) {
    validarPuerto(puertoOrigen);
    validarPuerto(puertoDestino);
    const largo = 8 + datos.length;
    const cabecera = [...N.u16(puertoOrigen), ...N.u16(puertoDestino), ...N.u16(largo), 0, 0];
    let checksum = N.checksum16([...pseudoEncabezado(ipOrigen, ipDestino, N.PROTOCOLO.UDP, largo), ...cabecera, ...datos]);
    /* En UDP un checksum 0 significa "no calculado"; el valor 0 se transmite como 0xFFFF. */
    if (checksum === 0) checksum = 0xffff;
    cabecera[6] = checksum >>> 8;
    cabecera[7] = checksum & 0xff;

    return {
      capa: 'transporte',
      protocolo: 'UDP',
      puertoOrigen, puertoDestino, largo, checksum, cabecera, datos,
      bytes: cabecera.concat(datos),
      resumen: `:${puertoOrigen} → :${puertoDestino} · ${datos.length} bytes`,
      campos: [
        N.campo('Puerto origen', 16, puertoOrigen, notaPuerto(puertoOrigen)),
        N.campo('Puerto destino', 16, puertoDestino, notaPuerto(puertoDestino)),
        N.campo('Length', 16, largo, `8 de cabecera + ${datos.length} de datos.`),
        N.campo('Checksum', 16, N.hex(checksum, 4), 'Sobre pseudo-encabezado IP + cabecera + datos.')
      ]
    };
  }

  const BANDERAS = ['URG', 'ACK', 'PSH', 'RST', 'SYN', 'FIN'];
  const BIT_BANDERA = { URG: 0x20, ACK: 0x10, PSH: 0x08, RST: 0x04, SYN: 0x02, FIN: 0x01 };

  function armarTcp({ puertoOrigen, puertoDestino, seq, ack = 0, banderas = {}, ventana = 65535, datos = [], ipOrigen, ipDestino, mss = null }) {
    validarPuerto(puertoOrigen);
    validarPuerto(puertoDestino);
    if (datos.length > MSS) throw new Error(`Los datos (${datos.length} bytes) exceden el MSS de ${MSS}`);
    const opciones = mss ? [2, 4, ...N.u16(mss)] : [];
    const largoCabecera = 20 + opciones.length;
    const banderasByte = BANDERAS.reduce((b, f) => (banderas[f] ? b | BIT_BANDERA[f] : b), 0);
    const cabecera = [
      ...N.u16(puertoOrigen), ...N.u16(puertoDestino),
      ...N.u32(seq >>> 0), ...N.u32(ack >>> 0),
      (largoCabecera / 4) << 4, banderasByte,
      ...N.u16(ventana), 0, 0, 0, 0,
      ...opciones
    ];
    const largo = largoCabecera + datos.length;
    const checksum = N.checksum16([...pseudoEncabezado(ipOrigen, ipDestino, N.PROTOCOLO.TCP, largo), ...cabecera, ...datos]);
    cabecera[16] = checksum >>> 8;
    cabecera[17] = checksum & 0xff;

    /* SYN y FIN consumen un número de secuencia aunque no lleven datos. */
    const largoSecuencia = datos.length + (banderas.SYN ? 1 : 0) + (banderas.FIN ? 1 : 0);
    const activas = BANDERAS.filter(f => banderas[f]);

    const campos = [
      N.campo('Puerto origen', 16, puertoOrigen, notaPuerto(puertoOrigen)),
      N.campo('Puerto destino', 16, puertoDestino, notaPuerto(puertoDestino)),
      N.campo('Sequence Number', 32, seq, datos.length
        ? `Número del primer byte de estos datos. Siguiente: ${seq + largoSecuencia}.`
        : (largoSecuencia ? 'Consume un número de secuencia aunque no lleva datos.' : null)),
      N.campo('Acknowledgment Number', 32, ack, banderas.ACK ? 'El siguiente byte que espera recibir.' : 'Sin ACK: el campo no se lee.'),
      N.campo('Data Offset', 4, largoCabecera / 4, `${largoCabecera} bytes de cabecera.`),
      N.campo('Reservado + CWR/ECE', 6, '0')
    ];
    BANDERAS.forEach(f => campos.push(N.campo(f, 1, banderas[f] ? '1' : '0')));
    campos.push(
      N.campo('Window', 16, ventana, 'Bytes que el receptor puede aceptar sin confirmar.'),
      N.campo('Checksum', 16, N.hex(checksum, 4), 'Sobre pseudo-encabezado IP + cabecera + datos.'),
      N.campo('Urgent Pointer', 16, '0')
    );
    if (mss) campos.push(N.campo('Opción MSS', 32, mss, `MTU ${N.MTU} − 20 de IP − 20 de TCP. Se anuncia solo en el SYN.`));

    return {
      capa: 'transporte',
      protocolo: 'TCP',
      puertoOrigen, puertoDestino, seq, ack, banderas: { ...banderas }, ventana, checksum, cabecera, datos,
      largoSecuencia,
      bytes: cabecera.concat(datos),
      resumen: `[${activas.join(', ')}] Seq=${seq}` + (banderas.ACK ? ` Ack=${ack}` : '') + (datos.length ? ` Len=${datos.length}` : ''),
      campos
    };
  }

  Object.assign(N, { MSS, PUERTOS_CONOCIDOS, EFIMERO_MIN, EFIMERO_MAX, BANDERAS, armarUdp, armarTcp });
})(typeof globalThis !== 'undefined' ? globalThis : window);
