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
