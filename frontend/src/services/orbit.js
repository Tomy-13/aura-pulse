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
  jday,
  sunPos,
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

const EARTH_KM = 6378.137,
  MU = 398600.4418;
// Trazas a lo largo de la órbita: 45 min previos y una vuelta (~92 min) por delante.
export function orbitTracks(record, date, past = 45, future = 92) {
  const line = (from, to) => {
    const coords = [];
    for (let m = from; m <= to; m += 1) {
      const p = orbitPosition(record, new Date(+date + m * 60000));
      if (p) coords.push([p.lat, p.lng, p.km / 6371]);
    }
    return coords;
  };
  return { past: line(-past, 0), future: line(0, future) };
}
// Círculo de visibilidad: puntos de la superficie desde donde la estación está sobre el horizonte.
export function footprint(lat, lng, km, steps = 72) {
  const radius = Math.acos(EARTH_KM / (EARTH_KM + km)),
    φ = (lat * Math.PI) / 180,
    λ = (lng * Math.PI) / 180,
    coords = [];
  for (let i = 0; i <= steps; i++) {
    const θ = (i / steps) * 2 * Math.PI,
      lat2 = Math.asin(
        Math.sin(φ) * Math.cos(radius) +
          Math.cos(φ) * Math.sin(radius) * Math.cos(θ),
      ),
      lng2 =
        λ +
        Math.atan2(
          Math.sin(θ) * Math.sin(radius) * Math.cos(φ),
          Math.cos(radius) - Math.sin(φ) * Math.sin(lat2),
        );
    coords.push([
      (lat2 * 180) / Math.PI,
      (((((lng2 * 180) / Math.PI + 180) % 360) + 360) % 360) - 180,
      0.002,
    ]);
  }
  return { radiusKm: radius * EARTH_KM, coords };
}
// Telemetría: posición, velocidad, parámetros orbitales, iluminación solar y vista desde el sitio.
export function telemetry(record, date, site) {
  const result = propagate(record, date);
  if (!result?.position || !result.velocity) return null;
  const gmst = gstime(date),
    p = eciToGeodetic(result.position, gmst),
    v = result.velocity,
    n = record.no / 60,
    a = Math.cbrt(MU / (n * n)),
    r = result.position,
    sun = sunPos(jday(date)).rsun,
    along = r.x * sun[0] + r.y * sun[1] + r.z * sun[2],
    perpendicular = Math.hypot(
      r.x - along * sun[0],
      r.y - along * sun[1],
      r.z - along * sun[2],
    ),
    // Sombra cilíndrica de la Tierra: suficiente para decir si la estación está al sol.
    sunlit = !(along < 0 && perpendicular < EARTH_KM);
  const out = {
    lat: degreesLat(p.latitude),
    lng: degreesLong(p.longitude),
    km: p.height,
    speedKmh: Math.hypot(v.x, v.y, v.z) * 3600,
    periodMin: (2 * Math.PI) / record.no,
    inclinationDeg: (record.inclo * 180) / Math.PI,
    apogeeKm: a * (1 + record.ecco) - EARTH_KM,
    perigeeKm: a * (1 - record.ecco) - EARTH_KM,
    sunlit,
  };
  if (site) {
    const look = ecfToLookAngles(
      {
        latitude: radiansLat(site.lat),
        longitude: radiansLong(site.lng),
        height: 0,
      },
      eciToEcf(r, gmst),
    );
    out.elevationDeg = (look.elevation * 180) / Math.PI;
    out.azimuthDeg = ((look.azimuth * 180) / Math.PI + 360) % 360;
    out.rangeKm = look.rangeSat;
  }
  return out;
}
