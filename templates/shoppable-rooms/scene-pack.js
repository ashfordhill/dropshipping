function check(condition, message) {
  if (!condition) throw new Error("Room pack: " + message);
}

const slug = value => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const positive = value => Number.isFinite(value) && value > 0;

// The pack uses pixels of the original photograph. The viewer uses a bounding
// box plus a local SVG path so markers and hit targets resize together.
function placementFor(room, hotspot, index) {
  const item = room.id + "/" + hotspot.product;
  const inside = point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite) &&
    point[0] >= 0 && point[0] <= room.width && point[1] >= 0 && point[1] <= room.height;
  check(inside(hotspot.pin), "pin outside the photograph for " + item);
  const polygons = hotspot.polygons ?? [];
  check(Array.isArray(polygons) && polygons.every(ring =>
    Array.isArray(ring) && ring.length >= 3 && ring.every(inside)), "invalid outline for " + item);
  const measure = hotspot.measure;
  check(!measure || (positive(measure.mm) && positive(measure.pixels) && hotspot.sizeLabel),
    "invalid scale reference for " + item);
  check(hotspot.layer === undefined || Number.isFinite(hotspot.layer), "invalid layer for " + item);

  const points = [hotspot.pin, ...polygons.flat()];
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const width = Math.max(1, Math.max(...xs) - left);
  const height = Math.max(1, Math.max(...ys) - top);
  const relative = ([x, y], units) => [units * (x - left) / width, units * (y - top) / height];
  const svgPoint = point => relative(point, 64).map(n => Number(n.toFixed(3))).join(" ");
  return {
    bounds: [left, top, left + width, top + height],
    pin: relative(hotspot.pin, 100),
    hitPath: polygons.map(ring => "M" + ring.map(svgPoint).join("L") + "Z").join(""),
    order: index + 1,
    layer: hotspot.layer ?? index + 1,
    sizeLabel: hotspot.sizeLabel,
    referenceMm: measure?.mm,
    referencePixels: measure?.pixels,
  };
}

export function scenePack(release, catalog) {
  check(release.version === 2 && Array.isArray(release.rooms) && release.rooms.length,
    "expected version 2 and at least one room");
  check(Array.isArray(catalog), "expected a product array");
  if (release.brand) {
    check(slug(release.brand.id) && typeof release.brand.name === "string" && release.brand.name.trim(),
      "a brand needs an ID and a name");
  }

  const products = new Map();
  for (const p of catalog) {
    check(slug(p.id) && !products.has(p.id), "invalid or duplicate product ID " + p.id);
    check(p.name && p.description && Number.isSafeInteger(p.price) && p.price >= 0,
      "missing product details for " + p.id);
    check(Array.isArray(p.views) && p.views.every(v => v.src && v.alt && v.label) &&
      new Set(p.views.map(v => v.src)).size >= 3, "expected three distinct product views for " + p.id);
    check(p.specs == null || (Array.isArray(p.specs) && p.specs.every(pair =>
      Array.isArray(pair) && pair.length === 2 && pair.every(value => typeof value === "string"))),
      "invalid specifications for " + p.id);
    products.set(p.id, { ...p, roomObject: undefined, specs: p.specs || [], roomIds: [] });
  }

  const roomIds = new Set();
  const rooms = release.rooms.map(room => {
    check(slug(room.id) && !roomIds.has(room.id), "invalid or duplicate room ID " + room.id);
    roomIds.add(room.id);
    check(room.name && room.title && room.image && room.alt && positive(room.width) && positive(room.height),
      "missing photograph or dimensions for " + room.id);
    check(Array.isArray(room.hotspots), "missing hotspot array for " + room.id);
    const placements = Object.create(null);
    for (const [index, hotspot] of room.hotspots.entries()) {
      const product = products.get(hotspot.product);
      check(product && !placements[hotspot.product], "unknown or duplicate hotspot " + room.id + "/" + hotspot.product);
      const placement = placementFor(room, hotspot, index);
      placements[hotspot.product] = placement;
      if (!product.roomIds.length || product.room === room.id) {
        product.roomObject = placement;
        product.primaryRoom = room.id;
      }
      product.roomIds.push(room.id);
    }
    return { ...room, thumbnail: room.thumbnail || room.image, rendered: true, placements };
  });

  const aliases = release.aliases || {};
  for (const [alias, id] of Object.entries(aliases)) {
    check(slug(alias) && !roomIds.has(alias) && roomIds.has(id), "invalid room alias " + alias);
  }
  return {
    rooms,
    products: [...products.values()].map(p => ({ ...p, room: p.primaryRoom || p.room })),
    brand: release.brand,
    aliases,
  };
}
