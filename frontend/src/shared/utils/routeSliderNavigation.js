// Reachable card-aligned destinations, with a single meaningful final stop.
export function getRouteSnapPoints(offsets, maxScroll) {
  const max = Math.max(0, maxScroll);
  const points = [];
  offsets.forEach((offset, index) => {
    const left = Math.max(0, Math.min(max, offset));
    if (!points.length || Math.abs(points[points.length - 1].left - left) > 1) {
      points.push({ left, index });
    }
  });
  // A sliver at the right boundary is not a separate card step. Replace the
  // penultimate destination with the real end so Previous moves visibly.
  if (points.length > 2) {
    const end = points[points.length - 1];
    const prev = points[points.length - 2];
    const step = prev.left - points[points.length - 3].left;
    if (Math.abs(end.left - max) <= 1 && end.left - prev.left < step / 2) {
      points.splice(points.length - 2, 2, { left: end.left, index: prev.index });
    }
  }
  return points;
}

export function nearestRouteSnap(points, left) {
  return points.reduce((best, point) => !best ||
    Math.abs(point.left - left) < Math.abs(best.left - left) ? point : best, null);
}

export function nextRouteSnap(points, left, direction) {
  if (!points.length) return null;
  const nearest = nearestRouteSnap(points, left);
  // Treat small layout rounding or an incomplete native snap as the same
  // position, and always advance to a different meaningful destination.
  const index = points.indexOf(nearest);
  const next = (index + (direction > 0 ? 1 : -1) + points.length) % points.length;
  return points[next];
}
