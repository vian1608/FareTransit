// Use reachable left-aligned snap points instead of the viewport center.
export function getRouteSnapPoints(offsets, maxScroll) {
  const max = Math.max(0, maxScroll);
  const points = [];
  offsets.forEach((offset, index) => {
    const left = Math.max(0, Math.min(max, offset));
    if (!points.length || Math.abs(points[points.length - 1].left - left) > 1) {
      points.push({ left, index });
    }
  });
  return points;
}

export function nearestRouteSnap(points, left) {
  return points.reduce((best, point) => !best ||
    Math.abs(point.left - left) < Math.abs(best.left - left) ? point : best, null);
}

export function nextRouteSnap(points, left, direction) {
  if (!points.length) return null;
  if (direction > 0) return points.find(point => point.left > left + 1) || points[0];
  return [...points].reverse().find(point => point.left < left - 1) || points[points.length - 1];
}
