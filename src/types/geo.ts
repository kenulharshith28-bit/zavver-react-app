export type GeoCoordinate = [
  number,
  number,
];

export type GeoPolygon = {
  type: "Polygon";

  coordinates: GeoCoordinate[][];
};
