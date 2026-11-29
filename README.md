# dropshipping

<p align="center"><img src=".docs/main-idea.png" width="400"/></p>

Have a non-SWE friend who wants to trial doing something like the above diagram, so I am helping with the software side of things. 

Besides having a website for listing products and placing orders, it would be ideal to have the UI support different skins so that multiple "brands" could be created pretty easily, since consumer interests are sensitive to change with trends.

Run `npm run dev:shop` to browse the local design preview. An illustrated floor plan opens five departments, including a potted tree for Plants and a chess table for Games & Toys. Each shelf opens with large square product photos, each with a small add button at its lower-right corner. The top-right controls switch between the gallery and a compact list. Product photos and demo prices live in the local checkout. [Open the storefront](http://127.0.0.1:5174/) · [Storefront UI plan](.docs/STOREFRONT_UI.md)

## Run the demo storefront

This repo uses line 2 of the dropshipping trial, from commit `4e1cce7`. Both demo brands share one catalog, checkout, fulfillment workflow, and operator console. Each brand supplies its own theme, home sections, and product selection.

From a fresh checkout with Node.js 24, run these commands in order. Seeding loads the demo brands and replaces the local catalog with fixture products.

```sh
npm ci
npm run db:migrate:local
npm run db:seed:local
npm run dev
```

Open [Sunny Demo Co.](http://demo.localhost:5173/) or [Slate Demo Studio](http://demo-alt.localhost:5173/). The demo uses fake checkout. You can follow an order in the [operator console](http://demo.localhost:5173/admin/) and read its confirmation in the [local email outbox](http://demo.localhost:5173/dev/outbox).

## Jeeves Diagram

### v1

![a](.docs/jeeves/v1.png)

I had Fable 5.2 take a look at the diagram. It addressed the 'too many arrows' thing on its own.

- The original build plan left out user accounts on purpose
- MockAdapter is to help validate real orders
- D1 can't do transactions or joins across databases. 
  - I think in this use case, having 1 database is fine since we aren't anticipating a ton of traffic here - a few hundred sales would be way more than expected at this point.

So far so good then!

### v0

![](.docs/jeeves/v0.png)

There are some immediate concerns with Opux 5.5 xhigh's first pass.

- Too many connections out of the Worker API and Admin Task Inbox API microservices. 
- Lots of dumping data across different lanes into 1 D1 tile.
- No user accounts supported
- MockAdapter seems test-related
- I need to look into what CJ and BuckyDrop do. Not sure.


