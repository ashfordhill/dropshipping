# dropshipping <!-- omit from toc -->

<p align="center"><img src=".docs/main-idea.png" width="400"/></p>

- [Background](#background)
- [Storefront Demo](#storefront-demo)
  - [IKEA Ideas](#ikea-ideas)
  - [Live Demo](#live-demo)
- [Backend](#backend)
- [Archive](#archive)
  - [Jeeves v1](#jeeves-v1)
  - [Jeeves v0](#jeeves-v0)

## Background

My non-SWE, younger friend in Wales wanted to try direct-to-consumer dropshipping after hearing about it from some random person. He doesn’t like his job, has a limited support system and lives in a garage. He tends to be unfocused and I wanted to create something cool to encourage him. I’m trying to be a role model and friend. I bought a new domain recently and have published a version of the template for him and he was excited and showed his grandma. 

A version of this template exists on that new domain as well. Wasn’t sure how things would turn out when I told him I’d make a site. If he wants to do anything with it, he will have to work at things himself. Not a business partner.

## Storefront Demo

> This demo was spun up with Astra 6.2 on max. It struggled coming up with too much novelty compared to Claude but it really nailed the AI image and slight spin on current UX formatting well. 

### IKEA Ideas

After messing around with different design possibilities, I thought AI could be leveraged to make generated images with 'rooms'. IKEA sometimes does this with their own products:

<p align="center">
  <img src=".docs/ux/ikea.png" alt="IKEA room showcase" width="800"/>
</p>

This can be seen in the last image of [this product listing](https://www.ikea.com/us/en/p/skadis-pegboard-black-50534378/). It's clearly not the primary way they list their products, but I've always loved this style of shopping. 

The modern UX of online stores feels so generic and reptitive after a while. See what I mean with:

- https://www.storefront.design/
- https://storefolio.co/

If that's how all brands are doing things, are they really standing out?

### Live Demo

See at [shop.ashhill.dev](https://shop.ashhill.dev/).

So why not use AI generated images to mix different products together without needing to stage a real environment? Plus, it can just look nicer than a thumbnail mixed with dozens of others on a white background with endless scrolling.

<p align="center">
  <img src=".docs/ux/kitchen.gif" alt="Kitchen room shopping demo" width="800"/>
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src=".docs/ux/gaming-wall.png" alt="Gaming wall room" width="100%"/>
    </td>
    <td width="50%" align="center">
      <img src=".docs/ux/plant-room.png" alt="Plant room" width="100%"/>
    </td>
  </tr>
</table>

## Backend

The backend went through several iterations when I was evaluating [Jeeves](https://www.github.com/ashfordhill). I'm going to revisit it with [Munkee](https://www.github.com/munkee) at a different point to finish it out, probably with heavy hand in additional prompting to make sure it's solid quality.

---
---
---

## Archive

### Jeeves v1

![](.docs/jeeves/v1.png)

I had Fable 5.2 take a look at the diagram. It addressed the 'too many arrows' thing on its own.

- The original build plan left out user accounts on purpose
- MockAdapter is to help validate real orders
- D1 can't do transactions or joins across databases. 
  - I think in this use case, having 1 database is fine since we aren't anticipating a ton of traffic here - a few hundred sales would be way more than expected at this point.

So far so good then!

### Jeeves v0

![](.docs/jeeves/v0.png)

There are some immediate concerns with Opux 5.5 xhigh's first pass.

- Too many connections out of the Worker API and Admin Task Inbox API microservices. 
- Lots of dumping data across different lanes into 1 D1 tile.
- No user accounts supported
- MockAdapter seems test-related
- I need to look into what CJ and BuckyDrop do. Not sure.


