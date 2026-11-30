import { copyFile, mkdir, readFile, realpath } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { scenePack } from "./scene-pack.js";

// A local sourcing directory can contain retired catalogs and work in progress.
// Publish the files reachable from the current room manifest and catalog.
export async function publishPack(directory, output) {
  const root = await realpath(directory);
  const dest = resolve(output);
  const inputFile = async (url, extensions) => {
    if (typeof url !== "string" || !/^\/(?!\/)[\w./-]+$/.test(url) ||
        url.split("/").slice(1).some(part => !part || part === "." || part === "..") || !extensions.test(url)) {
      throw new Error("Expected a local asset path in the room pack: " + url);
    }
    const file = await realpath(join(root, url.slice(1)));
    if (relative(root, file).split(sep)[0] === "..") throw new Error("Asset outside room pack: " + url);
    return file;
  };
  const json = /\.json$/;
  const image = /\.(webp|png|jpe?g|avif)$/i;
  const manifestUrl = "/room-views.json";
  let manifestFile;
  try {
    manifestFile = await inputFile(manifestUrl, json);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const manifest = manifestFile ? JSON.parse(await readFile(manifestFile, "utf8")) : {};
  const catalogUrl = manifest.catalog || "/catalog.json";
  const catalogFile = await inputFile(catalogUrl, json);
  const catalog = JSON.parse(await readFile(catalogFile, "utf8"));
  if (manifest.version !== undefined) scenePack(manifest, catalog);
  const files = new Map([[catalogUrl, catalogFile]]);
  if (manifestFile) files.set(manifestUrl, manifestFile);
  if (manifest.version === undefined) {
    const legacy = fileURLToPath(new URL("./assets/rooms/", import.meta.url));
    for (const id of ["kitchen", "desk", "plants", "bathroom", "games-toys"]) {
      if (manifest.rooms?.[id]) continue;
      for (const suffix of [".webp", "-thumb.webp"]) {
        files.set("/legacy-rooms/" + id + suffix, join(legacy, id + suffix));
      }
    }
  }
  const artwork = new Set();
  for (const room of Object.values(manifest.rooms || {})) {
    artwork.add(room.image);
    if (room.thumbnail) artwork.add(room.thumbnail);
  }
  for (const p of catalog) {
    if (p.thumbnail) artwork.add(p.thumbnail);
    for (const v of p.views) artwork.add(v.src);
    if (p.roomObject?.src) artwork.add(p.roomObject.src);
  }
  for (const url of artwork) files.set(url, await inputFile(url, image));
  for (const [url, file] of files) {
    const to = join(dest, url.slice(1));
    await mkdir(dirname(to), { recursive: true });
    await copyFile(file, to);
  }
}
