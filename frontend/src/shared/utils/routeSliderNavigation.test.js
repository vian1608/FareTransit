import { getRouteSnapPoints, nearestRouteSnap, nextRouteSnap } from './routeSliderNavigation';

describe('route carousel snap points', () => {
  const points = getRouteSnapPoints([0,304,608,912,1216,1520,1824], 920);
  test('desktop arrows move one reachable card, even when several cards are visible', () => {
    expect(nextRouteSnap(points, 0, 1)).toEqual({left:304,index:1});
    expect(nextRouteSnap(points, 304, 1)).toEqual({left:608,index:2});
    expect(nextRouteSnap(points, 608, -1)).toEqual({left:304,index:1});
  });
  test('end positions clamp and wrap without getting stuck on unreachable cards', () => {
    expect(points.map(p=>p.left)).toEqual([0,304,608,920]);
    expect(nextRouteSnap(points, 608, 1).left).toBe(920);
    expect(nextRouteSnap(points, 920, 1).left).toBe(0);
    expect(nextRouteSnap(points, 0, -1).left).toBe(920);
    expect(nextRouteSnap(points, 920, -1).left).toBe(608);
    expect(nextRouteSnap(points, 919, -1).left).toBe(608);
    expect(nextRouteSnap(points, 305, -1).left).toBe(0);
  });
  test('manual scrolling chooses the nearest left-aligned snap', () => {
    expect(nearestRouteSnap(points, 300).index).toBe(1);
    expect(nearestRouteSnap(points, 0).index).toBe(0);
  });
  test('no overflow does not invent a second destination', () => {
    expect(getRouteSnapPoints([0,304,608], 0)).toEqual([{left:0,index:0}]);
  });
});
