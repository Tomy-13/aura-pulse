// Presentación de la ficha sísmica: escalas y etiquetas puras, sin red ni DOM.
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
// Colores de la escala de intensidad (Mercalli modificada) que usa ShakeMap.
const MMI_COLORS = [
  "#ffffff",
  "#ffffff",
  "#bfccff",
  "#a0e6ff",
  "#80ffff",
  "#7aff93",
  "#ffff00",
  "#ffc800",
  "#ff9100",
  "#ff0000",
  "#c80000",
];
const clampMmi = (mmi) => Math.min(10, Math.max(1, Math.round(mmi)));
export const mmiRoman = (mmi) => ROMAN[clampMmi(mmi)];
export const mmiColor = (mmi) => MMI_COLORS[clampMmi(mmi)];
const PAGER = {
  green: "Verde · daños y víctimas improbables",
  yellow: "Amarilla · daños localizados posibles",
  orange: "Naranja · daños significativos probables",
  red: "Roja · catástrofe probable",
};
export const pagerLabel = (alert) => PAGER[alert] || "";
export const pagerColor = (alert) =>
  ({ green: "#4fd18b", yellow: "#ffd34d", orange: "#ff9a3d", red: "#ff5a5a" })[
    alert
  ] || "#9fb4bd";
export const formatPopulation = (n) =>
  Number.isFinite(n) && n > 0
    ? n >= 1e6
      ? (n / 1e6).toFixed(1).replace(".", ",") + " M hab."
      : n.toLocaleString("es-CL") + " hab."
    : "";
const DIRECTIONS = {
  N: "al norte",
  NNE: "al nornoreste",
  NE: "al noreste",
  ENE: "al estenoreste",
  E: "al este",
  ESE: "al estesureste",
  SE: "al sureste",
  SSE: "al sursureste",
  S: "al sur",
  SSW: "al sursuroeste",
  SW: "al suroeste",
  WSW: "al oestesuroeste",
  W: "al oeste",
  WNW: "al oestenoroeste",
  NW: "al noroeste",
  NNW: "al nornoroeste",
};
export const cityLabel = (city) =>
  city.distance_km + " km " + (DIRECTIONS[city.direction] || "") + " de";
// Resumen en una frase de la secuencia sísmica en el radio de la ficha.
export function sequenceSummary(sequence) {
  if (!sequence) return "";
  const { after, before, radius_km } = sequence;
  const parts = [];
  parts.push(
    after.count
      ? after.count +
          (after.count === 1 ? " réplica" : " réplicas") +
          " en los 7 días siguientes"
      : "Sin réplicas registradas en los 7 días siguientes",
  );
  parts.push(
    before.count
      ? before.count +
          (before.count === 1 ? " sismo previo" : " sismos previos") +
          " en los 30 días anteriores"
      : "sin sismos previos en los 30 días anteriores",
  );
  return parts.join(" y ") + " (radio de " + radius_km + " km).";
}
// Altura relativa (0–1) de cada barra del histograma de réplicas.
export const dayBars = (perDay) => {
  const peak = Math.max(1, ...perDay);
  return perDay.map((n) => n / peak);
};
