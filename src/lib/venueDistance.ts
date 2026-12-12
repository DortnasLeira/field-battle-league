export type Coordinates = { latitude: number; longitude: number };

export function distanceKm(origin: Coordinates, venue: Coordinates): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const lat = radians(venue.latitude - origin.latitude);
  const lon = radians(venue.longitude - origin.longitude);
  const arc =
    Math.sin(lat / 2) ** 2 +
    Math.cos(radians(origin.latitude)) * Math.cos(radians(venue.latitude)) * Math.sin(lon / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, arc)));
}
