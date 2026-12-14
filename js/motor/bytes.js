/* Utilidades de bytes: direcciones, enteros en orden de red y sumas de verificación.
   Todo el motor es JavaScript puro: corre igual en el navegador y en Node.
   Cada archivo se cuelga del mismo espacio de nombres, NetEd. */

(function (raiz) {
  'use strict';
  const NetEd = (raiz.NetEd = raiz.NetEd || {});

  const MAC_DIFUSION = 'FF:FF:FF:FF:FF:FF';
  const MAC_CERO = '00:00:00:00:00:00';

  function validarIpv4(ip) {
    if (typeof ip !== 'string') return false;
    const partes = ip.trim().split('.');
    return partes.length === 4 && partes.every(p => /^\d{1,3}$/.test(p) && Number(p) <= 255);
  }

  function ipABytes(ip) {
    if (!validarIpv4(ip)) throw new Error(`IPv4 inválida: ${ip}`);
    return ip.split('.').map(Number);
  }

  function ipANumero(ip) {
    return ipABytes(ip).reduce((n, b) => n * 256 + b, 0);
  }

  function enRed(ip, cidr) {
    const [red, largo] = cidr.split('/');
    const prefijo = Number(largo);
    if (prefijo === 0) return true;
    const mascara = (0xffffffff << (32 - prefijo)) >>> 0;
    return ((ipANumero(ip) & mascara) >>> 0) === ((ipANumero(red) & mascara) >>> 0);
  }

  /* RFC 1918: los tres bloques reservados para redes privadas. */
  function esPrivada(ip) {
    return enRed(ip, '10.0.0.0/8') || enRed(ip, '172.16.0.0/12') || enRed(ip, '192.168.0.0/16');
  }

  function macABytes(mac) {
    if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(mac)) throw new Error(`MAC inválida: ${mac}`);
    return mac.split(':').map(h => parseInt(h, 16));
  }

  const u16 = n => [(n >>> 8) & 0xff, n & 0xff];
  const u32 = n => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
  const leerU16 = (b, i) => ((b[i] << 8) | b[i + 1]) >>> 0;
  const leerU32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

  /* Suma en complemento a uno de palabras de 16 bits (RFC 1071). */
  function sumaUnos(bytes) {
    let suma = 0;
    for (let i = 0; i < bytes.length; i += 2) {
      suma += (bytes[i] << 8) | (bytes[i + 1] || 0);
      while (suma > 0xffff) suma = (suma & 0xffff) + (suma >>> 16);
    }
    return suma;
  }

  const checksum16 = bytes => (~sumaUnos(bytes)) & 0xffff;

  /* Un bloque con su checksum incluido suma 0xFFFF: así verifica el receptor. */
  const verificaChecksum = bytes => sumaUnos(bytes) === 0xffff;

  const TABLA_CRC = (() => {
    const tabla = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      tabla.push(c >>> 0);
    }
    return tabla;
  })();

  /* CRC-32 de IEEE 802.3, el mismo que usa el FCS de Ethernet. */
  function crc32(bytes) {
    let c = 0xffffffff;
    for (const b of bytes) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const textoABytes = texto => Array.from(new TextEncoder().encode(texto));
  const bytesATexto = bytes => new TextDecoder().decode(new Uint8Array(bytes));

  const hex = (n, digitos) => '0x' + n.toString(16).toUpperCase().padStart(digitos, '0');
const aHex = bytes => bytes.map(b => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');

  function volcadoHex(bytes) {
    const lineas = [];
    for (let i = 0; i < bytes.length; i += 16) {
      const fila = bytes.slice(i, i + 16).map(b => b.toString(16).toUpperCase().padStart(2, '0'));
      lineas.push(i.toString(16).padStart(4, '0') + '  ' + fila.join(' '));
    }
    return lineas.join('\n');
  }

  /* Un campo de cabecera tal como se muestra: nombre, tamaño en bits, valor y,
     si hace falta, una nota que explica de dónde sale el valor. */
  function campo(nombre, bits, valor, nota) {
    return { nombre, bits, valor: String(valor), nota: nota || null };
  }

  function tamanoLegible(bits) {
    if (bits % 8 !== 0) return `${bits} bit${bits === 1 ? '' : 's'}`;
    const b = bits / 8;
    return `${b} byte${b === 1 ? '' : 's'}`;
  }

  Object.assign(NetEd, {
    MAC_DIFUSION, MAC_CERO,
    validarIpv4, ipABytes, ipANumero, enRed, esPrivada, macABytes,
    u16, u32, leerU16, leerU32,
    sumaUnos, checksum16, verificaChecksum, crc32,
    textoABytes, bytesATexto, hex, aHex, volcadoHex, campo, tamanoLegible
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
