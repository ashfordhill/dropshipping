# Sunny Demo Co. storefront preview

Run `npm run dev:shop` with Node.js 24. The shop opens on All products. The earlier floor-plan bookmark opens the same storefront. [Open the shop](http://127.0.0.1:5174/) · [Floor-plan bookmark](http://127.0.0.1:5174/study.html)

## Shop by room

The illustrated menu occupies about a third of a desktop screen. Click the furniture or its sign to visit a shelf. Hovering a room lights its footprint, and its sign stays yellow while browsing that department. On a phone the map has a text key with product counts. Choosing a department folds the map away to give its photos more space. Direct department links open with the map folded. “Shop by room” opens it again.

| On the map | Department |
| --- | --- |
| Writing desk and lamp | [Desk](http://127.0.0.1:5174/#/room/desk) |
| Tiled alcove with a sink | [Bathroom](http://127.0.0.1:5174/#/room/bathroom) |
| Potted tree beside the stairs | [Plants](http://127.0.0.1:5174/#/room/plants) |
| Table set for chess | [Games & Toys](http://127.0.0.1:5174/#/room/games-toys) |
| Stove and hanging pans | [Kitchen](http://127.0.0.1:5174/#/room/kitchen) |

The built-in ImageGen tool extended the original two-room illustration. Both pieces use inked edges, honey-colored wood and paper grain. The department names, focus states and click targets are drawn in the interface so shoppers can use a keyboard or tap a sign. [Original floor plan](storefront/assets/studio-floor.webp) · [Original art brief](storefront/studio-floor.prompt.txt) · [Five-room artwork](storefront/assets/expanded-floor.webp) · [Expansion brief](storefront/expanded-floor.prompt.txt)

## Browsing and inspecting

All products and each department open with a photo gallery. A mint tab names the department on a light panel. The gallery fits three square photographs across a wide screen and two across a phone or narrow desktop pane. A green add button overlaps the lower-right corner of each photograph. The name and USD price sit underneath. The Plants shelf shows the full two-row desktop layout. [Open the Plants gallery](http://127.0.0.1:5174/#/room/plants?view=grid)

The two controls at the top right switch between the gallery and compact rows. The shop remembers the shopper’s choice. A shared shelf link can open a specific view. Search covers names, departments and product terms across the whole shop.

Each product opens at its own URL. The main photograph shows the full frame. Picture thumbnails select the other views and support the arrow keys. Selecting the main photo opens a larger viewer with a magnifier. Back returns to the originating shelf or search and restores the shopper’s place.

The local preview has 21 products and 66 gallery photos, with three or four distinct photographs for every product. Plants has six products. Desk, Bathroom and Kitchen each have four, and Games & Toys has three.

## Bag and footer

The small add button leaves the shopper on the shelf. The bag combines all departments, supports quantity changes and keeps its contents after a refresh. Prices and subtotals use illustrative USD amounts. The separate storefront on port 5173 runs the fixture checkout.

The slim footer has a price note and three share icons. Instagram uses the device share sheet where file sharing is supported and saves a JPEG on desktop. X opens a post composer and Email opens a draft. Shares include the product or room name, plus the URL when served on a public host.

## Local catalog

The interface and shop illustrations live under `.docs/storefront/`. The preview reads the shopper-facing catalog and images from `.docs/ui-plan.local/shop-public/`. Each entry in `catalog.json` has an ID, a room key, a name, a product type (`kind`), a price in cents, a description, search terms, specifications and a `views` array of photo URLs, labels and alt text. The gallery shows the first full-size product photo. Compact rows use the optional `thumbnail` URL and fall back to the same photo. Product photographs, sourcing records and prices stay local. A fresh checkout opens with empty shelves.
