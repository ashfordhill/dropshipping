// One release pairs the finished room photographs with the exact catalog they
// depict. Older local previews have only a plain catalog and separate cutouts.
export async function loadShowroom(baseRooms, signal) {
  const response = await fetch("/room-views.json", { signal });
  let release = {};
  if (response.status !== 404) {
    if (!response.ok) throw new Error("Room photographs unavailable");
    // Vite returns the HTML entry point for an absent file in development.
    if (!response.headers.get("Content-Type")?.includes("text/html")) {
      release = await response.json();
    }
  }

  const catalogResponse = await fetch(release.catalog || "/catalog.json", { signal });
  if (!catalogResponse.ok) throw new Error("Catalog unavailable");
  const catalog = await catalogResponse.json();
  if (!Array.isArray(catalog)) throw new Error("Invalid catalog");

  const shots = release.rooms || {};
  const rooms = baseRooms.map((room) => {
    const shot = shots[room.id];
    return shot
      ? { ...room, image: shot.image, thumbnail: shot.thumbnail, alt: shot.alt, rendered: true }
      : room;
  });
  const products = catalog.map((product) => {
    const shot = shots[product.room];
    return shot ? { ...product, roomObject: shot.items?.[product.id] } : product;
  });
  return { products, rooms };
}
