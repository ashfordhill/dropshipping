# Shoppable rooms

A shoppable room pairs one furnished photograph with product hotspots. The same catalog supplies the product list, detail pages, gallery and bag. IKEA describes a similar interaction as “Shop the look.” [IKEA room example](https://www.ikea.com/us/en/ideas/styles/curated-by-me/black-and-white-style-with-an-element-of-colourful-chaos-pub7384a590/)

## Run a different collection

With Node.js 24 and the repository dependencies installed, run the following from the repository root. The included Window Studio example has a 690 × 540 photograph and a fictional oak board with three views.

```sh
SHOP_PACK_DIR=templates/shoppable-rooms/example npm run dev:shop
```

The template also runs independently. Copy this entire template directory into a new project, run `npm install` there, then `npm run dev`. That standalone project opens the included example.

Copy the example directory to start a collection. Set `SHOP_PACK_DIR` to that directory. Each collection owns its JSON and images. Room names, count, order, dimensions, brand and product links all come from those files. The first room opens at the home URL. [Example room manifest](example/room-views.json) · [Example product catalog](example/catalog.json)

## Prepare a room with AI

1. Give the image model an interior brief, several photographs of each exact product, and maker measurements. Identify the surfaces supporting the objects and the direction of daylight. Generate a single furnished photograph.
2. Give the finished photograph to a vision model along with its **actual pixel width and height** and the catalog IDs. Ask it to mark each visible product with a point inside the product and trace its visible outline. A new render or a crop needs fresh coordinates.
3. Open the room on a phone and desktop. Click each product and the neighboring furniture. For example, clicking an object resting on a tray should select the object, while clicking exposed wood should select the tray. The makers’ galleries and measurements support closer inspection.

A short prompt for generating the annotations is:

```text
Use the supplied photograph at its original width and height. The products to tag
are the supplied catalog IDs. For each visible product, return its product ID,
a pin as [x,y], and polygons as arrays of [x,y] vertices. The origin is the upper
left. Trace the visible object. Add inner rings for holes and for objects hiding
its surface. Keep each pin inside its own product. Omit furnishings.
Return a JSON hotspot array. Use the supplied measurements verbatim.
```

## Manifest and coordinates

`room-views.json` uses `version: 2`. Its `catalog` points to the product JSON. The optional `brand` contains `id`, `name` and `suffix`. Each room in the ordered `rooms` array supplies `id`, `name`, `title`, `alt`, `image`, `width`, `height` and `hotspots`. Optional `caption` and `scaleNote` describe the image source and its scale reference. An optional `thumbnail` can reduce the size of the room navigation. The optional `aliases` object maps past room IDs to current ones for bookmarked links.

| Hotspot field | Meaning |
| --- | --- |
| `product` | A catalog ID. A product may appear in several rooms or only in the index. |
| `pin` | Marker center in original photo pixels, measured from the top left. |
| `polygons` | Optional visible outlines in the same pixels. A second ring can cut out a hole. With only a pin, the marker opens the item. |
| `layer` | Optional stacking order for overlapping targets. Higher numbers are nearer the viewer. |
| `sizeLabel` | Optional product measurement, including which part or configuration it describes. |
| `measure` | Optional `{ "mm": 230, "pixels": 343 }` reference for the 10 cm guide, measured on the finished photograph at the product’s depth. |

The example catalog shows the gallery and price format. Prices are integer US cents. Each product has a unique lowercase ID, name, description and at least three distinct gallery images with labels and alt text. The `room` field can select its primary room. Local, origin-relative image URLs such as `/images/board.webp` work for both the gallery and downloadable sharing images. [Working example](example/room-views.json) · [Sample gallery photographs](example/images/) · [Sample photography prompt](example/board-photography.prompt.txt)

## Publish on Cloudflare

`npm run build:shop` writes the static shop into `templates/shoppable-rooms/dist`. It copies the active manifest and catalog and follows their image references. Original source boards, render prompts and retired product catalogs stay in the working directory.

With Wrangler signed into the Cloudflare account that owns the zone, run the following with the requested shop hostname. The hostname can be supplied each time or attached to the dedicated Worker in Cloudflare. This deploys the room viewer and its browser-local bag. [Cloudflare custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

```sh
npm run deploy:shop -- --domain <shop-hostname>
```

Set `SHOP_PACK_DIR` for a different collection. By default the commands use the local shop collection when present and the included example on a fresh checkout. The checkout and order-processing application has its own deployment. [Order-processing deployment](../../.docs/DEPLOY.md)
