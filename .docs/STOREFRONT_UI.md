# Sunny Demo Co. storefront preview

Run `npm run dev:shop` with Node.js 24 to open the local shop. The desk and bathroom shelves each have a direct link. [Desk](http://127.0.0.1:5174/#/room/desk) · [Bathroom](http://127.0.0.1:5174/#/room/bathroom)

## The room menu

The two department keys occupy the left 31.7% of a wide screen. A coral writing desk sits on a butter-yellow key. A lavender bathtub sits on a mint key. Each key has its room name molded into the face, a visible press depth, and a check when selected. The whole surface responds to touch, pointer, and keyboard. On a phone, the keys sit side by side above the collection. Opening a product gives that space to the photos.

The short shadows and rounded lettering carry over from automation-pitch and Jeeves. The color grouping and raised controls draw on the EP–133 sampler. Playdate informed the readable silhouettes and the use of one strong accent for an action. The room sculptures were created for this shop. [EP–133](https://teenage.engineering/products/ep-133) · [Playdate](https://play.date/) · [Desk artwork](storefront/assets/desk.webp) · [Bath artwork](storefront/assets/bathroom.webp)

## Browsing and inspecting

Bathroom and phone browsing open as rows with a product photo, name, proposed USD price, and a small add button. The four-item desktop Desk shelf opens as a two-column icon grid. Shoppers can switch either collection between rows and tiles. That choice survives a refresh. Search covers both rooms.

Dusen Dusen’s bathroom collection pairs each colorful object with a short name and a visible price. The preview uses the same economy of information in its browse rows. [Dusen Dusen bathroom collection](https://www.dusendusen.com/collections/bathroom)

Selecting a product opens its own URL. The main photo shows the entire source frame. Beneath it, picture thumbnails select the other views. The arrow keys step between thumbnails. Selecting the large photo opens a viewer with fit and magnified sizes. The back link restores the originating shelf or search results.

The local catalog has six products and nineteen source images. Each item has at least three distinct views. The galleries include scale, placement, construction details, and dimensions.

## Bag and footer

The small add button leaves the shopper on the shelf. The bag combines both departments, supports quantity changes, and keeps its contents after a refresh. The prices and subtotal are illustrative retail amounts. The separate storefront on port 5173 runs the fixture checkout.

The footer has a price note and three share icons. Instagram uses the device share sheet where file sharing is supported and saves a JPEG on desktop. X opens a post composer and Email opens a draft. Local preview shares include the product or room name. Publicly accessible URLs can also be included when the preview is served on a public host.

## Local catalog

The interface and original art live under `.docs/storefront/`. The server reads only the shopper-facing catalog and pictures from `.docs/ui-plan.local/shop-public/`. The local `catalog.json` contains an array of products with an ID, room, name, type (`kind`), price in cents, description, search terms, specifications, and a list of photo URLs, labels, and alt text. Photography sources and supplier records stay in the ignored sourcing directory. A checkout with no local catalog opens with empty shelves.
