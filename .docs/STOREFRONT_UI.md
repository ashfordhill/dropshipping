# Sunny Demo Co. showroom

Run `npm run dev:shop` with Node.js 24. The local design preview opens in a photoreal kitchen. The arrows at either side of the photograph change rooms. The room thumbnails also work as direct links. [Open the showroom](http://127.0.0.1:5174/) · [Browse all products](http://127.0.0.1:5174/#/catalog)

## Shopping the rooms

Click the object itself, its numbered marker, or its matching row under **In this room**. The product panel shows a studio photo, price, description and actual measurements. **Show 10 cm guide** draws a reference line at the depth of the selected item. **Enlarge room** opens a larger photograph with the same interactive objects. Drag the enlarged photo with a mouse, swipe it on a phone, or focus it and use the arrow keys to pan.

| Room | Local selection |
| --- | --- |
| [Kitchen](http://127.0.0.1:5174/#/room/kitchen) | Four countertop items |
| [Gaming desk](http://127.0.0.1:5174/#/room/desk) | Seven items including a keyboard, mouse and controller stand |
| [Plant room](http://127.0.0.1:5174/#/room/plants) | Six watering, planting and propagation items |
| [Bathroom](http://127.0.0.1:5174/#/room/bathroom) | Four vanity and shower items |
| [Games & toys](http://127.0.0.1:5174/#/room/games-toys) | Three tabletop games |

The five backgrounds are original ImageGen photographs of fictional rooms. The merchandise comes from actual product photographs placed on the surfaces. Only the merchandise is interactive. For example, the gaming desk’s console and monitor are furnishings. The briefs specify the surfaces, camera and scale references used in each image. [Room photographs](storefront/assets/rooms/) · [Generation briefs](storefront/room-photography.prompt.txt)

## How scale works

The room photographs have a common coordinate system of 1536 × 1024 pixels. Each item is anchored to its contact point and sized from a physical measurement matched to a feature in its own photograph. That feature can be a keyboard edge, a cup diameter, or the trunk of an assembled toy. Each room uses a scale reference in its image. The kitchen and bathroom use tile spacing, the gaming desk uses monitor width, and the plant and games rooms use the edges of their respective tables. The renderer accounts for surface depth. The kitchen also recedes horizontally along its backsplash. The photograph, product, hit area, and ruler resize together.

The displayed dimensions describe the product or the named part. The room gives an approximate impression of its physical size. The perspective of the generated room and the angle of the source photograph both affect its appearance. The 10 cm guide uses the same local scale as the selected product.

## Catalog and product views

**All products** shows the complete local selection of 24 products in one compact, alphabetized index. Each row has a thumbnail, one-line description, demo price and add button. Search and the room filter can be combined and shared in a URL. The index takes its cue from McMaster-Carr’s scannable catalog. [McMaster-Carr](https://www.mcmaster.com/)

**Product details** opens a dedicated page with thumbnail navigation and an enlarged photo viewer. The local assortment includes 75 gallery photos, with at least three distinct views per product. Back restores the selected room item or the catalog search. Room selection and individual products can be bookmarked, and the previous `study.html` entry point still opens the shop.

The bag persists locally across visits and rooms, with quantity controls and USD subtotals. Prices are illustrative. The slim footer shares a room or product through an Instagram-compatible photo, X, or email. The fixture checkout runs in the separate application on port 5173.

## Catalog and assets

The tracked interface, generated room photos and isolated storefront configuration live under `.docs/storefront/`. The local catalog, supplier photographs, cutouts and illustrative prices live under `.docs/ui-plan.local/shop-public/`. Source links, evidence and measurement records live under `.docs/sourcing.local/room-realism/`. A fresh checkout shows the five rooms with an empty catalog.

A catalog entry supplies the existing price in cents, room, product description, specifications and photo gallery. The optional `summary` is used in the index. A `roomObject` supplies a transparent image, reference image dimensions, a measured span in millimeters and pixels, an anchor, a human-readable size and the product’s marker position. The 64 × 64 SVG hit shape follows the product’s visible silhouette. A product can appear in the catalog before room photography is prepared.
