import type { GeoJsonMultiPolygon, GeoJsonPolygon } from '@intiva/shared';
import { customType } from 'drizzle-orm/pg-core';

type Position = [number, number];
type LinearRing = Position[];

function formatRing(ring: LinearRing): string {
  return `(${ring.map(([lon, lat]) => `${lon} ${lat}`).join(', ')})`;
}

export function polygonToEwkt(geom: GeoJsonPolygon): string {
  const rings = geom.coordinates.map(formatRing).join(', ');
  return `SRID=4326;POLYGON(${rings})`;
}

export function multiPolygonToEwkt(geom: GeoJsonMultiPolygon): string {
  const polygons = geom.coordinates
    .map((poly) => `(${poly.map(formatRing).join(', ')})`)
    .join(', ');
  return `SRID=4326;MULTIPOLYGON(${polygons})`;
}

/**
 * Drizzle custom column type for `GEOMETRY(Polygon, 4326)`.
 * Accepts GeoJSON Polygon objects or raw EWKT strings when writing to PostGIS.
 */
export const postgisPolygon = customType<{
  data: GeoJsonPolygon | string;
  driverData: string;
}>({
  dataType() {
    return 'geometry(Polygon, 4326)';
  },
  toDriver(value) {
    if (typeof value === 'string') return value;
    return polygonToEwkt(value);
  },
  fromDriver(value) {
    return value;
  },
});

/**
 * Drizzle custom column type for `GEOMETRY(MultiPolygon, 4326)`.
 * Accepts GeoJSON MultiPolygon objects or raw EWKT strings when writing to PostGIS.
 */
export const postgisMultiPolygon = customType<{
  data: GeoJsonMultiPolygon | string;
  driverData: string;
}>({
  dataType() {
    return 'geometry(MultiPolygon, 4326)';
  },
  toDriver(value) {
    if (typeof value === 'string') return value;
    return multiPolygonToEwkt(value);
  },
  fromDriver(value) {
    return value;
  },
});
