// All geometry uses the original photograph's pixels. Each pair on a reference
// edge spans the same physical width at a different depth in the room.
export const sceneWidth = 1536;
export const sceneHeight = 1024;

const settings = [
  [
    "kitchen",
    "Kitchen",
    "The kitchen",
    "A sunlit limestone worktop, olive tile and an oak kitchen with a chrome sink.",
    "100 mm backsplash tiles",
    null,
  ],
  [
    "desk",
    "Gaming desk",
    "The gaming desk",
    "A walnut desk with a mountain landscape on a monitor and a white console beside it.",
    "598 mm monitor display",
    [
      [535, 718 / 598],
      [925, 1.69],
    ],
  ],
  [
    "plants",
    "Plant room",
    "The plant room",
    "A pale oak potting bench between leafy plants, beside a bright garden window.",
    "1,650 mm potting bench",
    [
      [566, 1143 / 1650],
      [673, 1432 / 1650],
    ],
  ],
  [
    "bathroom",
    "Bathroom",
    "The bathroom",
    "A pale stone vanity with a recessed sink, brass fittings and rose-colored square tiles.",
    "100 mm wall tiles",
    [
      [640, 1.06],
      [866, 1.24],
    ],
  ],
  [
    "games-toys",
    "Games & toys",
    "The games room",
    "A low oak coffee table in front of a rust-colored sofa, with a rug and bookshelves.",
    "1,000 mm coffee table",
    [
      [398, 997 / 1000],
      [645, 1348 / 1000],
    ],
  ],
];

const files = import.meta.glob("./assets/rooms/*.webp", { eager: true, import: "default" });
export const rooms = settings.map(([id, name, title, alt, reference, scale]) => ({
  id,
  name,
  title,
  alt,
  reference,
  scale,
  image: files["./assets/rooms/" + id + ".webp"],
  thumbnail: files["./assets/rooms/" + id + "-thumb.webp"],
}));
export const roomById = Object.assign(
  Object.create(null),
  Object.fromEntries(rooms.map((room) => [room.id, room])),
);

export function roomPath(id, item) {
  const path = "/room/" + id;
  return item ? path + "?" + new URLSearchParams({ item }) : path;
}

export function catalogPath(query = "", room = "") {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (room) params.set("room", room);
  return params.size ? "/catalog?" + params : "/catalog";
}

function pixelsPerMm(room, x, y) {
  if (room.id === "kitchen") {
    // The tile wall recedes to the right. Its 100 mm joints measure 150 px
    // at x=300 and 118 px at x=1320. Scale grows towards the counter lip.
    const wallScale = 1.5 - ((x - 300) * 0.32) / 1020;
    const depth = (y - (556 - 0.069 * x)) / 248;
    return wallScale * (1 + 0.17 * depth);
  }
  const [[backY, backScale], [frontY, frontScale]] = room.scale;
  return backScale + ((frontScale - backScale) * (y - backY)) / (frontY - backY);
}

export function projectObject(room, object) {
  if (object.bounds) {
    // Bounds and the measured reference belong to the finished photograph,
    // including its perspective. The hit region and ruler share that frame.
    const [left, top, right, bottom] = object.bounds;
    return {
      x: (left + right) / 2,
      y: bottom,
      width: right - left,
      height: bottom - top,
      ruler: (100 * object.referencePixels) / object.referenceMm,
    };
  }
  const { x, y, calibrationY = y, imageWidth, imageHeight, referenceMm, referencePixels } = object;
  const density = pixelsPerMm(room, x, calibrationY);
  const factor = (density * referenceMm) / referencePixels;
  return {
    x,
    y,
    width: imageWidth * factor,
    height: imageHeight * factor,
    ruler: 100 * density,
  };
}
