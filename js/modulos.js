/* Describe los tres módulos para la interfaz: qué se puede configurar,
   qué se simula y qué se le pregunta al estudiante. */

(function () {
  'use strict';
  const N = window.NetEd;

  N.MODULOS = [
    {
      id: 1,
      titulo: 'Sockets',
      escenarios: [
        {
          id: 'tcp',
          nombre: 'TCP: flujo de bytes',
          objetivo: 'Un socket TCP es un flujo de bytes. El "\\n" que cierra el mensaje lo acordaron los dos programas: TCP no distingue mensajes.',
          limites: [
            'El mensaje cabe en un solo segmento y llega completo antes de la primera lectura. Con una ventana real, las lecturas y los segmentos se entrelazan.',
            'El servidor pide recv(buff_size) bytes y el sistema le devuelve lo que ya llegó, como máximo esa cantidad.'
          ],
          params: { buff: 4, marcador: true, cachesPobladas: true },
          controles: [
            { id: 'buff', etiqueta: 'buff_size del servidor', opciones: [
              { valor: 4, etiqueta: '4 bytes (el del ejemplo)' },
              { valor: 16, etiqueta: '16 bytes' },
              { valor: 1024, etiqueta: '1024 bytes' }
            ] },
            { id: 'marcador', etiqueta: 'Marca de fin de mensaje', opciones: [
              { valor: true, etiqueta: 'Con "\\n", como en el ejemplo' },
              { valor: false, etiqueta: 'Sin marca de fin' }
            ] }
          ],
          codigo: N.codigoM1Tcp,
          simular: N.simularM1Tcp,
          preguntas: N.preguntasM1Tcp,
          respuestas: N.respuestasM1Tcp
        },
        {
          id: 'udp',
          nombre: 'UDP: sin conexión',
          objetivo: 'Un socket UDP intercambia datagramas sueltos. Cada envío lleva su destino, nadie confirma la entrega y el servidor se entera de quién le escribió por el propio datagrama.',
          limites: [
            'El timeout del escenario alcanza para cualquier respuesta que sí fue enviada: solo vence cuando no existe ninguna. Un timeout real es un número fijo y puede vencer aunque la respuesta venga en camino.',
            'Un socket UDP sin connect() no recibe los avisos ICMP. El programa se entera solo porque deja de llegar lo que esperaba.',
            'Las pérdidas se eligen mensaje por mensaje para que el caso sea reproducible. En una red real las decide el camino.'
          ],
          params: { mensajes: 2, perdidas: ['ninguna', 'vuelta', 'ninguna'], puertoDestino: 5000, ttl: 64, timeout: 'ninguno', cachesPobladas: true },
          controles: [
            { id: 'mensajes', etiqueta: 'Mensajes que envía el cliente', opciones: [1, 2, 3].map(n => ({ valor: n, etiqueta: String(n) })) },
            { id: 'perdidas', etiqueta: 'En el camino', repetir: 'mensajes', opciones: [
              { valor: 'ninguna', etiqueta: 'Llega ida y vuelta' },
              { valor: 'ida', etiqueta: 'Se pierde la ida' },
              { valor: 'vuelta', etiqueta: 'Se pierde la vuelta' }
            ] },
            { id: 'puertoDestino', etiqueta: 'Puerto de destino', opciones: [
              { valor: 5000, etiqueta: '5000 (donde escucha el servidor)' },
              { valor: 5001, etiqueta: '5001 (nadie lo abrió)' }
            ] },
            { id: 'ttl', etiqueta: 'TTL de salida', opciones: [
              { valor: 64, etiqueta: '64 (llega sin problema)' },
              { valor: 2, etiqueta: '2 (muere en el segundo router)' }
            ] },
            { id: 'timeout', etiqueta: 'Espera del cliente', opciones: [
              { valor: 'ninguno', etiqueta: 'Sin timeout: espera para siempre' },
              { valor: 'si', etiqueta: 'Con timeout' }
            ] }
          ],
          codigo: N.codigoM1,
          simular: N.simularM1,
          preguntas: N.preguntasM1,
          respuestas: N.respuestasM1
        }
      ]
    },
    {
      id: 2,
      titulo: 'Aplicación',
      escenarios: [
        {
          id: 'http',
          nombre: 'HTTP/1.1',
          objetivo: 'La línea vacía (\\r\\n\\r\\n) separa los encabezados del cuerpo, y Content-Length dice cuántos bytes trae el cuerpo. Si no llegaron todos, hay que leer otra vez.',
          limites: [
            'Aquí cada lectura devuelve exactamente un segmento, porque el cliente lee apenas llega. Un cliente real puede leer de una vez varios segmentos que ya estén en el búfer.',
            'El orden de los encabezados no importa: el servidor los lee por nombre. Los encabezados con prefijo "X-" dejaron de recomendarse.',
            'No hay TLS ni HTTP/2: el mensaje viaja como texto sobre TCP.'
          ],
          params: { ruta: '/', metodo: 'GET', host: true, connection: 'close', cachesPobladas: true },
          controles: [
            { id: 'metodo', etiqueta: 'Método', opciones: [
              { valor: 'GET', etiqueta: 'GET' },
              { valor: 'HEAD', etiqueta: 'HEAD (solo encabezados)' }
            ] },
            { id: 'ruta', etiqueta: 'Ruta', opciones: [
              { valor: '/', etiqueta: '/ (HTML)' },
              { valor: '/estilos.css', etiqueta: '/estilos.css (CSS)' },
              { valor: '/logo.png', etiqueta: '/logo.png (PNG)' },
              { valor: '/no-existe', etiqueta: '/no-existe' }
            ] },
            { id: 'host', etiqueta: 'Encabezado Host', opciones: [
              { valor: true, etiqueta: 'Host: www.example.com' },
              { valor: false, etiqueta: 'Sin Host' }
            ] },
            { id: 'connection', etiqueta: 'Connection', opciones: [
              { valor: 'close', etiqueta: 'close (cerrar al terminar)' },
              { valor: 'keep-alive', etiqueta: 'keep-alive (reutilizar la conexión)' }
            ] }
          ],
          codigo: null,
          simular: N.simularHttp,
          preguntas: N.preguntasHttp,
          respuestas: N.respuestasHttp
        },
        {
          id: 'dns',
          nombre: 'DNS',
          objetivo: 'La consulta del curso pide example.com con ID 0 por UDP al puerto 53. La respuesta repite el ID, comprime el nombre con un puntero y devuelve el registro A.',
          limites: [
            'En el curso la consulta va a 8.8.8.8, un resolver que usa anycast y contesta desde la copia más cercana. Aquí hay un solo servidor DNS y no consulta a ningún otro.',
            'Cuando no hay registro AAAA, una respuesta real incluye el SOA de la zona en la sección Authority. Aquí esa sección se omite: solo se ve que Answer llega vacío.'
          ],
          params: { tipo: 1, rd: false, cachesPobladas: true },
          controles: [
            { id: 'tipo', etiqueta: 'Tipo de registro pedido', opciones: [
              { valor: 1, etiqueta: 'A (dirección IPv4)' },
              { valor: 28, etiqueta: 'AAAA (dirección IPv6)' }
            ] },
            { id: 'rd', etiqueta: 'Bit RD (recursión deseada)', opciones: [
              { valor: false, etiqueta: '0, como en el ejemplo del curso' },
              { valor: true, etiqueta: '1, se pide recursión' }
            ] }
          ],
          codigo: null,
          simular: N.simularDns,
          preguntas: N.preguntasDns,
          respuestas: N.respuestasDns
        }
      ]
    },
    {
      id: 3,
      titulo: 'Transporte',
      escenarios: [
        {
          id: 'transporte',
          nombre: 'TCP y UDP',
          objetivo: 'Los mismos 3000 bytes viajan de las dos formas. TCP numera bytes y confirma cada segmento antes de enviar el siguiente; UDP manda datagramas independientes y no se entera de lo que se pierde.',
          limites: [
            'TCP se muestra en modo stop-and-wait: un solo segmento en vuelo. TCP real usa una ventana deslizante y mantiene varios segmentos viajando a la vez.',
            'No hay control de congestión ni arranque lento. El temporizador de retransmisión y todos los tiempos son ilustrativos.'
          ],
          params: { transporte: 'tcp', perdida: 'ninguna', cachesPobladas: true },
          controles: [
            { id: 'transporte', etiqueta: 'Protocolo', opciones: [
              { valor: 'tcp', etiqueta: 'TCP (confirma y retransmite)' },
              { valor: 'udp', etiqueta: 'UDP (sin confirmación)' }
            ] },
            { id: 'perdida', etiqueta: 'Pérdida en el camino', opciones: [
              { valor: 'ninguna', etiqueta: 'Nada se pierde' },
              { valor: '1', etiqueta: 'Se pierde el segmento 1' },
              { valor: '2', etiqueta: 'Se pierde el segmento 2' },
              { valor: '3', etiqueta: 'Se pierde el segmento 3' }
            ] }
          ],
          codigo: null,
          simular: N.simularM3,
          preguntas: N.preguntasM3,
          respuestas: N.respuestasM3
        }
      ]
    }
  ];
})();
