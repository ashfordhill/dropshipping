import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
// @ts-expect-error the room template is standalone JavaScript
import { scenePack } from "../templates/shoppable-rooms/scene-pack.js";
// @ts-expect-error the static pack publisher is standalone JavaScript
import { publishPack } from "../templates/shoppable-rooms/publish-pack.mjs";

const example = fileURLToPath(new URL("../templates/shoppable-rooms/example/", import.meta.url));
async function fixture() {
  const read = async (name: string) => JSON.parse(await readFile(join(example, name), "utf8"));
  return { pack: await read("room-views.json"), products: await read("catalog.json") };
}

it("reuses a product in two photographs with different sizes and independent hotspot geometry", async () => {
  const { pack, products } = await fixture();
  const first = pack.rooms[0];
  const pointOnly = {
    ...first, id: "portrait", width: 350, height: 800,
    hotspots: [{ product: products[0].id, pin: [100, 640] }],
  };
  pack.rooms = [pointOnly, first];
  const result = scenePack(pack, products);
  const placed = result.products[0];
  expect(placed.room).toBe(first.id);
  expect(placed.roomIds).toEqual(["portrait", first.id]);
  expect(result.rooms[0].placements[placed.id]).toMatchObject({
    bounds: [100, 640, 101, 641], hitPath: "", referenceMm: undefined,
  });
  expect(placed.roomObject.hitPath.match(/M/g)).toHaveLength(2);
  expect(products[0]).not.toHaveProperty("roomObject");
});

it("rejects broken product references and annotations outside the source photograph", async () => {
  const { pack, products } = await fixture();
  const hotspot = pack.rooms[0].hotspots[0];
  hotspot.pin = [100, 2000];
  expect(() => scenePack(pack, products)).toThrow("pin outside the photograph");
  hotspot.product = "missing";
  expect(() => scenePack(pack, products)).toThrow("unknown or duplicate hotspot");
});

it("requires three distinct gallery images for each product", async () => {
  const { pack, products } = await fixture();
  products[0].views.fill(products[0].views[0]);
  expect(() => scenePack(pack, products)).toThrow("three distinct product views");
});

it("packages the working example from its active asset references", async () => {
  const destination = await mkdtemp(join(tmpdir(), "shoppable-rooms-test-"));
  try {
    await publishPack(example, destination);
    expect((await readdir(destination)).sort()).toEqual(["catalog.json", "images", "room-views.json"]);
    expect(await readdir(join(destination, "images"))).toHaveLength(6);
  } finally {
    await rm(destination, { recursive: true, force: true });
  }
});
