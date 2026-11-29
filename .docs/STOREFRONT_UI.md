# Sunny Demo Co. storefront preview

Run `npm run dev:shop` with Node.js 24. The shop opens on All products. The earlier floor-plan bookmark opens the same storefront. [Open the shop](http://127.0.0.1:5174/) · [Floor-plan bookmark](http://127.0.0.1:5174/study.html)

## Shop by room

The illustrated menu occupies about a third of a desktop screen. Click the furniture or its sign to visit a shelf. Hovering a room lights its footprint, and its sign stays yellow while browsing that department. On a phone the map has a text key with product counts. Choosing a department folds it away to give the list more space. “Shop by room” opens it again.

| On the map | Department |
| --- | --- |
| Writing desk and lamp | [Desk](http://127.0.0.1:5174/#/room/desk) |
| Tiled alcove with a sink | [Bathroom](http://127.0.0.1:5174/#/room/bathroom) |
| Potted tree beside the stairs | [Plants](http://127.0.0.1:5174/#/room/plants) |
| Table set for chess | [Games & Toys](http://127.0.0.1:5174/#/room/games-toys) |
| Stove and hanging pans | [Kitchen](http://127.0.0.1:5174/#/room/kitchen) |

The built-in ImageGen tool extended the original two-room illustration. Both pieces use inked edges, honey-colored wood and paper grain. The department names, focus states and click targets are drawn in the interface so shoppers can use a keyboard or tap a sign. [Original floor plan](storefront/assets/studio-floor.webp) · [Original art brief](storefront/studio-floor.prompt.txt) · [Five-room artwork](storefront/assets/expanded-floor.webp) · [Expansion brief](storefront/expanded-floor.prompt.txt)

## Browsing and inspecting

All products brings the five departments together in a compact tile grid on desktop and in rows on phones. Every room opens as a list with a photo, name, USD price and a small add button. Rows keep their natural height even on a short shelf. The list and grid buttons remember a shopper’s choice across visits. Search covers names, departments and product terms across the whole shop.

Each product opens at its own URL. The main photograph shows the full frame. Picture thumbnails select the other views and support the arrow keys. Selecting the main photo opens a larger viewer with a magnifier. Back returns to the originating shelf or search and restores the shopper’s place.

The local preview has 18 products and 56 gallery photos, with three or four distinct photographs for every product. Desk, Bathroom and Kitchen each have four products. Plants and Games & Toys each have three.

## Bag and footer

The small add button leaves the shopper on the shelf. The bag combines all departments, supports quantity changes and keeps its contents after a refresh. Prices and subtotals use illustrative USD amounts. The separate storefront on port 5173 runs the fixture checkout.

The slim footer has a price note and three share icons. Instagram uses the device share sheet where file sharing is supported and saves a JPEG on desktop. X opens a post composer and Email opens a draft. Shares include the product or room name, plus the URL when served on a public host.

## Local catalog

The interface and shop illustrations live under `.docs/storefront/`. The preview reads the shopper-facing catalog and images from `.docs/ui-plan.local/shop-public/`. Each entry in `catalog.json` has an ID, a room key, a name, a product type (`kind`), a price in cents, a description, search terms, specifications and a `views` array of photo URLs, labels and alt text. The optional `thumbnail` URL supplies a smaller browse image. Entries without it use the first gallery view. Product photographs, sourcing records and prices stay local. A fresh checkout opens with empty shelves.
