import { scenePack } from "./scene-pack.js";

export async function loadShowroom(baseRooms, signal) {
  const response = await fetch("/room-views.json", { signal });
  let release = {};
  if (response.status !== 404) {
    if (!response.ok) throw new Error("Room photographs unavailable");
    if (!response.headers.get("Content-Type")?.includes("text/html")) release = await response.json();
  }
  const catalogResponse = await fetch(release.catalog || "/catalog.json", { signal });
  if (!catalogResponse.ok) throw new Error("Catalog unavailable");
  const catalog = await catalogResponse.json();
  if (!Array.isArray(catalog)) throw new Error("Invalid catalog");
  if (release.version !== undefined) return scenePack(release, catalog);

  // Earlier previews supplied either an unversioned room map or a catalog of cutouts.
  const shots = release.rooms || {};
  const rooms = baseRooms.map(room => {
    const shot = shots[room.id];
    return shot ? { ...room, image: shot.image, thumbnail: shot.thumbnail, alt: shot.alt, rendered: true } : room;
  });
  const products = catalog.map(product => {
    const shot = shots[product.room];
    return shot ? { ...product, roomObject: shot.items?.[product.id] } : product;
  });
  return { products, rooms };
}
