import {
  Body,
  Equator,
  MakeTime,
  Observer,
  SiderealTime,
} from "astronomy-engine";

const geocenter = new Observer(0, 0, 0);

// Punto de la superficie con el Sol en el cénit: latitud = declinación,
// longitud = ascensión recta menos tiempo sidéreo aparente de Greenwich.
export function subsolarPoint(date) {
  const time = MakeTime(date);
  const sun = Equator(Body.Sun, time, geocenter, true, true);
  const lng = ((((sun.ra - SiderealTime(time)) * 15 + 540) % 360) + 360) % 360;
  return { lat: sun.dec, lng: lng - 180 };
}

// Matriz 3×3 (por filas) que lleva un vector ecuatorial (x hacia el equinoccio, z al polo
// norte celeste) al espacio del globo de globe.gl, fijo a la Tierra: una estrella de
// ascensión recta α queda sobre la longitud α − tiempo sidéreo, como el Sol en subsolarPoint.
export function equatorialToGlobe(date) {
  const g = SiderealTime(MakeTime(date)) * 15 * (Math.PI / 180),
    s = Math.sin(g),
    c = Math.cos(g);
  return [-s, c, 0, 0, 0, 1, c, s, 0];
}
