# SimulaRedes

Simulador didáctico que reúne los tres módulos del curso en una sola página.
El estudiante configura un caso y simula. El paso de predecir el resultado está
en la página, bloqueado hasta más adelante. Mientras corre, se ve el mensaje
viajar salto a salto por la red.

Sigue el patrón de `plataforma/` (el viaje del paquete) y de `simulador-http/`
(predecir antes de observar, y declarar en cada pantalla dónde la simulación no
es fiel). No tiene servidor ni dependencias.

## Cómo ejecutar

```bash
cd simulador-integrado
python3 -m http.server 8000
# visitar http://localhost:8000
```

También funciona abriendo `index.html` directamente.

```bash
node pruebas.js   # invariantes de protocolo de los tres módulos
```

## Los tres módulos

| Módulo | Escenarios | Qué se aprende |
| --- | --- | --- |
| 1 · Sockets | TCP: flujo de bytes, UDP: sin conexión | El ejemplo del curso: el servidor lee con `recv(4)` hasta ver el `\n`, que es un acuerdo entre los programas y no de TCP. En UDP, cada envío lleva su destino y nadie confirma. |
| 2 · Aplicación | HTTP/1.1, DNS | La línea vacía separa los encabezados del cuerpo y `Content-Length` dice cuántos bytes faltan. La consulta DNS del curso (`example.com`, ID 0) y su respuesta, bit a bit. |
| 3 · Transporte | TCP y UDP | Los mismos 3000 bytes por las dos vías. TCP numera bytes, confirma cada segmento y retransmite con el mismo número si uno se pierde. UDP no se entera. |

## Qué se ve

La página sigue un orden de trabajo:

1. **Configura el caso** (lateral): los parámetros del escenario y el botón
   Simular. Debajo, plegado, el bloque de predicción (próximamente) y, en el
   módulo 1, la descarga de los programas.
2. **Observa el viaje**: la red animada con su reproducción.
3. **Recorrido** y **Qué lleva**, uno al lado del otro, y al final los límites
   del escenario.

- La red: cliente, dos routers, servidor y servidor DNS. El mensaje es una caja
  que recorre el cable, sale del socket, se detiene en cada equipo y entra al
  socket del destino. En un router solo se reenvía. Vale a la ida y a la vuelta.
- El recorrido de ese paquete, salto por salto. Los mensajes ya terminados quedan
  en una sola línea.
- Qué lleva: la etiqueta, los números del protocolo y el cambio de TTL cuando un
  router lo reenvía.

ARP no aparece: las direcciones MAC ya están resueltas. En el módulo 1 el
programa del cliente y el del servidor se descargan, no se muestran en la página.

Los tiempos son ilustrativos y los huecos largos (un timeout, una
retransmisión) se saltan en la reproducción. Con las flechas del teclado se
recorre salto por salto. La velocidad Normal es la de seguir el viaje; Rápida
lo recorre sin las pausas.

## Fidelidad

Cada campo que se muestra se construye de verdad: checksums IPv4, TCP y UDP,
CRC-32 de la trama, números de secuencia que cuentan bytes, TTL que decrementa
en cada salto. `pruebas.js` recorre las combinaciones de parámetros y comprueba
esos invariantes, más uno heredado de `simulador-http`: toda opción que se
ofrece para predecir es alcanzable, y la respuesta correcta siempre está entre
las opciones.

Cada escenario declara sus límites en la pantalla. El principal: TCP se muestra
en modo *stop-and-wait*, un segmento en vuelo, y la pantalla lo dice.
