// La distance a vol d'oiseau entre deux points, et sa forme lisible.

export interface Point {
  latitude: number;
  longitude: number;
}

/** En metres, par la formule de haversine. */
export function distanceMetres(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** « 350 m », « 1,2 km » (« 1.2 km » en anglais). */
export function distanceLisible(metres: number, langue: string): string {
  if (metres < 1000) return `${Math.max(50, Math.round(metres / 50) * 50)} m`;
  const km = (metres / 1000).toFixed(1);
  return `${langue === 'fr' ? km.replace('.', ',') : km} km`;
}
