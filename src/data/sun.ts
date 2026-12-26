/* Fond des pages de la maison : il suit le soleil, avec les mêmes teintes que la page Maison. */

type Rgb = [number, number, number];

/** [hauteur du soleil en degrés, haut du ciel, bas du ciel] */
const SKY: [number, Rgb, Rgb][] = [
  [-12, [20, 21, 22], [31, 32, 33]],
  [-4, [27, 27, 28], [56, 50, 48]],
  [0, [47, 44, 43], [94, 74, 62]],
  [8, [71, 69, 66], [117, 105, 92]],
  [20, [72, 72, 70], [111, 109, 103]],
  [40, [80, 80, 77], [125, 123, 116]],
];

/** Centre de la France : assez juste pour une teinte. */
const LATITUDE = 46.5;
const LONGITUDE = 2.5;

/** Hauteur du soleil en degrés, à un degré près. */
export function sunElevation(date: Date): number {
  const rad = Math.PI / 180;
  const days = date.getTime() / 86_400_000 - 10_957.5; // depuis le 1er janvier 2000 à midi
  const anomaly = (357.53 + 0.9856003 * days) * rad;
  const longitude = (280.46 + 0.9856474 * days + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * rad;
  const tilt = 23.44 * rad;
  const declination = Math.asin(Math.sin(tilt) * Math.sin(longitude));
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(longitude), Math.cos(longitude));
  const hourAngle = ((280.46 + 360.9856474 * days) % 360) * rad + LONGITUDE * rad - ascension;
  return Math.asin(Math.sin(LATITUDE * rad) * Math.sin(declination) + Math.cos(LATITUDE * rad) * Math.cos(declination) * Math.cos(hourAngle)) / rad;
}

export function sky(elevation: number): { top: string; bottom: string } {
  const e = Math.min(40, Math.max(-12, elevation));
  const i = Math.max(1, SKY.findIndex(([at]) => at >= e));
  const [from, to] = [SKY[i - 1]!, SKY[i]!];
  const t = (e - from[0]) / (to[0] - from[0]);
  const mix = (a: Rgb, b: Rgb) => `rgb(${a.map((v, k) => Math.round(v * (1 - t) + b[k]! * t)).join(', ')})`;
  return { top: mix(from[1], to[1]), bottom: mix(from[2], to[2]) };
}

/** Pose les teintes du moment, puis les suit. */
export function followSun() {
  const paint = () => {
    const { top, bottom } = sky(sunElevation(new Date()));
    document.documentElement.style.setProperty('--sky-top', top);
    document.documentElement.style.setProperty('--sky-bottom', bottom);
  };
  paint();
  setInterval(paint, 5 * 60_000);
}
