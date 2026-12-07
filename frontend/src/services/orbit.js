import {
  json2satrec,
  propagate,
  gstime,
  eciToGeodetic,
  eciToEcf,
  ecfToLookAngles,
  degreesLat,
  degreesLong,
  radiansLat,
  radiansLong,
} from "satellite.js";
export const recordFor = (omm) => json2satrec(omm);
export function orbitPosition(record, date) {
  const result = propagate(record, date);
  if (!result?.position) return null;
  const p = eciToGeodetic(result.position, gstime(date));
  return {
    lat: degreesLat(p.latitude),
    lng: degreesLong(p.longitude),
    km: p.height,
  };
}
export function orbitTrack(record, date) {
  const coords = [];
  for (let i = 0; i <= 96; i += 2) {
    const p = orbitPosition(record, new Date(+date + i * 60000));
    if (p) coords.push([p.lat, p.lng, p.km / 6371]);
  }
  return coords;
}
export function nextPass(record, date, lat, lng) {
  const observer = {
    latitude: radiansLat(lat),
    longitude: radiansLong(lng),
    height: 0,
  };
  const elevation = (t) => {
    const d = new Date(t),
      p = propagate(record, d)?.position;
    return p
      ? (ecfToLookAngles(observer, eciToEcf(p, gstime(d))).elevation * 180) /
          Math.PI
      : -90;
  };
  const start = +date;
  let prev = elevation(start);
  if (prev >= 10) return { time: date.toISOString(), ongoing: true };
  for (let t = start + 30000; t <= start + 48 * 3600000; t += 30000) {
    const current = elevation(t);
    if (prev < 10 && current >= 10) {
      let a = t - 30000,
        b = t;
      while (b - a > 1000) {
        const mid = (a + b) / 2;
        if (elevation(mid) >= 10) b = mid;
        else a = mid;
      }
      return { time: new Date(b).toISOString(), ongoing: false };
    }
    prev = current;
  }
  return null;
}
