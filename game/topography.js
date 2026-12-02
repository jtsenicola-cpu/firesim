/**
 * Organic Barangay San Isidro Topography & Curved Boulevard Layout.
 * Shared by terrain mesh, outdoor fluid drainage, fighter footing,
 * road/sidewalk geometry, streetlamps, trees, and hillside buildings.
 */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Returns the Z-axis curve offset (in meters) for the boulevard at world X.
 * Straight across the 4 central houses (x: -4..36) so house walkways meet the
 * sidewalk cleanly, then gently curving into organic outer road bends.
 */
export function getRoadCurveOffsetZ(x) {
  // Smooth bend outside the central 4-house stretch
  const distFromCore = Math.max(0, Math.abs(x - 16.0) - 18.0);
  const blend = smoothstep(0, 22.0, distFromCore);
  const dir = x < 16.0 ? -1 : 1;
  return dir * blend * 2.15 * Math.sin(Math.min(Math.PI * 0.65, distFromCore * 0.048));
}

export function getRoadCenterZ(x) {
  return 8.7 + getRoadCurveOffsetZ(x);
}

/**
 * Returns smooth, realistic rolling ground elevation (meters above baseY -0.185).
 * - Central 4-house terrace & basketball court are graded flat (0.0m) so indoor
 *   floors and court lines never clip.
 * - Northern hillside rises gently (+1.4m to +2.4m) toward the Fire Station,
 *   Bahay Kubos, Watchtower, and Warehouse.
 * - Eastern & Western knolls add tactical high-ground cover (+0.7m to +1.3m).
 * - Southern drainage basin dips gently (-0.35m) so floodwater flows downhill.
 */
export function getBarangayElevation(x, z) {
  // 1. Broad rolling hills & gentle coastal slope
  const northHill = smoothstep(-2.0, -24.0, z) * 2.05;
  const westKnoll = Math.exp(-((x + 36.0) * (x + 36.0) / 360 + (z + 8.0) * (z + 8.0) / 300)) * 1.15;
  const eastKnoll = Math.exp(-((x - 66.0) * (x - 66.0) / 420 + (z - 2.0) * (z - 2.0) / 380)) * 1.05;
  const southDip = -smoothstep(14.0, 29.0, z) * 0.35;
  const undulation =
    Math.sin(x * 0.065 + 0.5) * Math.cos(z * 0.085 - 0.3) * 0.34 +
    Math.sin(x * 0.12 - z * 0.09) * 0.14;

  const rawElev = northHill + westKnoll + eastKnoll + southDip + undulation;

  // 2. Smoothly grade the 4 central house pads (x: -6..38, z: -4.8..5.4) to 0.0m
  const dxHouse = Math.max(0, Math.abs(x - 16.0) - 21.5);
  const dzHouse = Math.max(0, Math.abs(z - 0.2) - 4.8);
  const houseDist = Math.hypot(dxHouse, dzHouse);
  const houseBlend = smoothstep(0.0, 7.5, houseDist);

  // 3. Smoothly grade the central basketball court (x: 8..24, z: 16..24) to 0.0m
  const dxCourt = Math.max(0, Math.abs(x - 16.0) - 8.2);
  const dzCourt = Math.max(0, Math.abs(z - 20.0) - 4.2);
  const courtDist = Math.hypot(dxCourt, dzCourt);
  const courtBlend = smoothstep(0.0, 5.5, courtDist);

  return rawElev * houseBlend * courtBlend;
}
