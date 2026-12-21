# Sintonía

Juego cooperativo de pistas y números (de 2 a 10 jugadores) que se juega con el móvil.

## Jugar online

**https://gonzalordgz.github.io/sintonia/**

1. Abre esa dirección en el ordenador o la tele: es el **tablero**, con el código QR.
2. Cada jugador escanea el QR con el móvil (o abre el enlace que le pases) y escribe su nombre. Se puede entrar desde cualquier sitio: otra WiFi, datos móviles…
3. Pulsad «Empezar partida».

No hay servidor propio: la partida vive en el navegador del tablero, y tablero y móviles se pasan los mensajes a través de un servidor público de mensajería (MQTT en `broker.emqx.io`). La pestaña del tablero tiene que seguir abierta durante la partida.

## Jugar en local (opcional)

```
cd ITO
node server.js
```

Abre http://localhost:3000. Si el móvil no abre la página, puede que el Firewall de Windows esté bloqueando Node: permite el acceso en "Redes privadas" cuando salga el aviso. Hace falta internet igualmente (para el servidor de mensajería).

## Reglas

- Cada jugador recibe en secreto un número del 1 al 100.
- En pantalla aparece un tema con una escala (1 = …, 100 = …).
- Cada uno escribe una pista que represente su número según el tema, **sin decir el número**.
- Colocad las cartas en el tablero de menor a mayor. Cualquiera puede moverlas con ▲▼: debatid hasta estar de acuerdo.
- Revelad de una en una, de la más baja a la más alta. Cada carta más baja que una ya revelada cuesta una vida (hay 3).
- Nivel 1: 1 carta por jugador; nivel 2: 2 cartas; nivel 3: 3 cartas. Superad el nivel 3 para ganar.

Los temas están en `themes.js`; puedes añadir los tuyos.

## Versión

Arriba, junto al título, se ve la versión cargada: **v5 ✓** si es la última subida, **publicando…** si GitHub aún la está desplegando (1-2 minutos), o un enlace para **recargar** si ya está publicada una más nueva.

El número lo pone `tools/pre-commit` en `version.js` en cada commit. En una copia nueva del repositorio, instálalo con:

```
cp tools/pre-commit .git/hooks/pre-commit
```
