# Sunny Demo Co. showroom

Run `npm run dev:shop` with Node.js 24. The shoppable-room template accepts an ordered set of photographs, product hotspots and a catalog. [Template and working example](../templates/shoppable-rooms/PATTERN.md) The local design preview opens in a photoreal kitchen. The arrows at either side of the photograph change rooms. The room thumbnails also work as direct links. [Open the showroom](http://127.0.0.1:5174/) · [Browse all products](http://127.0.0.1:5174/#/catalog)

## Shopping the rooms

Click the object itself, its numbered marker, or its matching row under **In this room**. The product panel shows a studio photo, price, description and actual measurements. **Show 10 cm guide** draws a reference line at the depth of the selected item. **Enlarge room** opens a larger photograph with the same interactive objects. Drag the enlarged photo with a mouse, swipe it on a phone, or focus it and use the arrow keys to pan.

| Room | Local selection |
| --- | --- |
| [Kitchen](http://127.0.0.1:5174/#/room/kitchen) | Stovetop kettle, glass pour-over brewer, stoneware mug and raised oak tray |
| [Gaming desk](http://127.0.0.1:5174/#/room/desk) | Keyboard, mouse, felt and cork desk mat, and controller stand |
| [Plant room](http://127.0.0.1:5174/#/room/plants) | Watering can, copper mister, propagation vases and tabletop greenhouse |
| [Bathroom](http://127.0.0.1:5174/#/room/bathroom) | Soap dispenser, travertine tray and smoked-glass carafe set |
| [Gaming wall](http://127.0.0.1:5174/#/room/gaming-wall) | Black wall organizer, wireless audio headset, controller charging dock and felt VR case |

Each room is one AI-generated photograph. On the kitchen tray, the glass brewer reflects the green backsplash and the mug casts a shadow onto the oak. Clicking the glass selects the brewer. Clicking the exposed wood selects the tray. The same convention applies to the other rooms. The console and monitor on the gaming desk are furnishings.

## Rendering from maker photographs

1. Start with the empty room, two or three clear maker photographs of the same item and finish, and its published measurements. Choose angles that show the silhouette, sides and distinctive details.
2. Supply the room and product references together. Specify the contact surface, camera angle, light direction and one familiar size reference. For example, place the brewer on the oak tray next to 100 mm backsplash tiles. Ask the model to render the whole scene so the glass transmits the background and the brewer casts a shadow onto the tray.
3. Compare the rendered product with the maker views. Check the handle shape, finish, proportions and size against nearby objects. Revise the image before tracing clickable outlines. The local rooms were made with ImageGen. FLUX.2 also supports editing a scene with multiple image references. For dimension-critical shots, a supplier CAD model in Blender Cycles gives direct control over geometry and contact shadows. [FLUX.2 multi-reference editing](https://help.bfl.ai/articles/6546682167-what-is-multi-reference-editing) · [Blender Cycles](https://www.blender.org/features/rendering/)

The **10 cm guide** uses a measured feature in the finished photograph, such as a keyboard edge or the counter tile at an item's depth. The 1536 × 1024 photograph, clickable outlines and guide resize together. Room scale is approximate. The product panel gives the maker’s measurements and identifies the part or configuration they describe.

## Catalog and product views

**All products** shows the local selection of 19 products in one compact, alphabetized index. Each row has a thumbnail, one-line description, demo price and add button. Search and the room filter can be combined and shared in a URL. The index takes its cue from McMaster-Carr’s scannable catalog. [McMaster-Carr](https://www.mcmaster.com/)

**Product details** opens a dedicated page with 62 maker-sourced gallery views across the assortment, at least three per item. Choose a thumbnail to inspect a detail or enlarge the photograph. From the catalog, **See it in the room** selects the item in the room photograph. Back returns to the catalog search or the previously selected item. Room selections and product details can be bookmarked.

The bag persists locally across visits and rooms, with quantity controls and USD subtotals. Prices are illustrative and direct fulfillment for the preview assortment is unverified. The slim footer shares a room or product through an Instagram-compatible photo, X, or email. The fixture checkout runs in the separate application on port 5173.

## Catalog and assets

The reusable interface and its fictional Window Studio collection live in `templates/shoppable-rooms/`. A fresh checkout opens the working example. The local five-room collection keeps its current manifest, catalog, finished photographs and original maker galleries in `.docs/ui-plan.local/shop-public/`. [Template guide](../templates/shoppable-rooms/PATTERN.md) · [Local room photographs](ui-plan.local/shop-public/room-edits/) · [Gaming wall prompt](sourcing.local/gaming-wall/render/gaming-wall.prompt.txt)

Each room supplies its own photograph, pixel dimensions and product hotspots. The clickable outline can include holes so exposed wood, a headset and the pegboard behind it remain distinct targets. The compact index and bag share the same product IDs across rooms. Older local previews can still open their unversioned room catalogs. [Example hotspot coordinates](../templates/shoppable-rooms/example/room-views.json)
