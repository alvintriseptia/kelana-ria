function cross(a, b, point) {
  return (b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]);
}

function edges(shape) {
  return shape.map((point, index) => [point, shape[(index + 1) % shape.length]]);
}

function crosses([a, b], [c, d]) {
  return cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
}

export function contains(shape, point) {
  const [x, y] = point;
  let inside = false;
  for (const [a, b] of edges(shape)) {
    if (cross(a, b, point) === 0 && Math.min(a[0], b[0]) <= x && x <= Math.max(a[0], b[0]) &&
        Math.min(a[1], b[1]) <= y && y <= Math.max(a[1], b[1])) return true;
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function overlap(a, b) {
  return a.some(point => contains(b, point)) || b.some(point => contains(a, point)) ||
    edges(a).some(first => edges(b).some(second => crosses(first, second)));
}

export function validShape(shape) {
  if (shape.length < 3 || new Set(shape.map(String)).size !== shape.length) return false;
  const sides = edges(shape);
  const area = sides.reduce((sum, [a, b]) => sum + a[0] * b[1] - a[1] * b[0], 0);
  return area !== 0 && !sides.some((edge, index) => sides.slice(index + 1).some(other => crosses(edge, other)));
}

export function geometryFindings(draft) {
  const result = [];
  if (!validShape(draft.boundary)) {
    result.push({ id: "batas", text: "Batas area perlu sedikitnya tiga sudut tanpa sisi yang berpotongan." });
  }
  for (const zone of draft.zones) {
    if (!validShape(zone.shape)) {
      result.push({ id: zone.id, text: `${zone.name} perlu sedikitnya tiga sudut yang membentuk zona.` });
      continue;
    }
    if (zone.shape.some(point => !contains(draft.boundary, point))) {
      result.push({ id: zone.id, text: `Pindahkan garis ${zone.name} ke dalam batas area.` });
    }
    for (const location of draft.points.filter(point => point.zone === zone.id && !contains(zone.shape, point.at))) {
      result.push({ id: zone.id, text: `${location.name} berada di luar zona ${zone.name}.` });
    }
    const other = draft.zones.find(item => item.id > zone.id && validShape(item.shape) && overlap(zone.shape, item.shape));
    if (other) result.push({ id: zone.id, text: `${zone.name} tumpang tindih dengan ${other.name}.` });
  }
  for (const location of draft.points) {
    if (!contains(draft.boundary, location.at)) result.push({ id: location.id, text: `${location.name} berada di luar batas area.` });
  }
  return result;
}
