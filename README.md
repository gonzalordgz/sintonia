# Sintonía

Juego cooperativo de pistas y números (de 2 a 10 jugadores) que se juega con el móvil.

## Cómo arrancarlo

```
cd ITO
node server.js
```

1. Abre http://localhost:3000 en el ordenador o la tele: es el **tablero**, con el código QR.
2. Cada jugador escanea el QR con el móvil (tiene que estar en **la misma WiFi**) y escribe su nombre.
3. Pulsad «Empezar partida».

Si el móvil no abre la página, puede que el Firewall de Windows esté bloqueando Node: permite el acceso en "Redes privadas" cuando salga el aviso.

## Reglas

- Cada jugador recibe en secreto un número del 1 al 100.
- En pantalla aparece un tema con una escala (1 = …, 100 = …).
- Cada uno escribe una pista que represente su número según el tema, **sin decir el número**.
- Colocad las cartas en el tablero de menor a mayor. Cualquiera puede moverlas con ▲▼: debatid hasta estar de acuerdo.
- Revelad de una en una, de la más baja a la más alta. Cada carta más baja que una ya revelada cuesta una vida (hay 3).
- Nivel 1: 1 carta por jugador; nivel 2: 2 cartas; nivel 3: 3 cartas. Superad el nivel 3 para ganar.

Los temas están en `themes.js`; puedes añadir los tuyos.
