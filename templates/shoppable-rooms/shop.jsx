import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, matchPath, useLocation, useNavigate, useNavigationType } from "react-router";
import { Catalog } from "./catalog";
import { Dialog } from "./dialog";
import { Gallery } from "./gallery";
import { Icon } from "./icons";
import { RoomViewer } from "./room-viewer";
import { loadShowroom } from "./showroom";
import { catalogPath, projectObject, roomPath, rooms } from "./rooms";
import "./shop.css";

const formatUSD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const price = (cents) => formatUSD.format(cents / 100);

function Header({ brand, brandName, inRooms, inCatalog, count, openBag }) {
  return (
    <header className="topbar">
      <div className="header-inner">
        <Link className="brand" to="/" aria-label={brandName + " home"}>
          <span className="brand-sun" aria-hidden="true" />
          {brand.name}{brand.suffix && <span className="brand-suffix">{brand.suffix}</span>}
        </Link>
        <nav className="main-nav" aria-label="Shop navigation">
          <Link to="/" aria-current={inRooms ? "page" : undefined}>
            Rooms
          </Link>
          <Link to="/catalog" aria-current={inCatalog ? "page" : undefined}>
            All products
          </Link>
        </nav>
        <button
          className="bag-key"
          onClick={openBag}
          aria-haspopup="dialog"
          aria-label={"Bag, " + count + (count === 1 ? " item" : " items")}
        >
          <Icon name="bag" />
          <span>Bag</span>
          <span className="bag-count">{count}</span>
        </button>
      </div>
    </header>
  );
}

function Detail({ product, back, backLabel, add, goBack, room, fromCatalog }) {
  return (
    <article className="detail">
      <Link to={back} onClick={goBack} className="back-link">
        <Icon name="back" /> {backLabel}
      </Link>
      <div className="product-layout">
        <div className="product-title">
          <p className="product-kind">{product.kind}</p>
          <h1 tabIndex="-1" data-view-title>
            {product.name}
          </h1>
          <span className="detail-price">{price(product.price)}</span>
        </div>
        <Gallery key={product.id} product={product} />
        <div className="purchase">
          <p className="description">{product.description}</p>
          <button type="button" className="buy-key" onClick={() => add(product)}>
            Add to bag <Icon name="plus" />
          </button>
          {fromCatalog && product.roomObject && (
            <Link className="details-link" to={roomPath(room.id, product.id)}>
              See it in {room.title.toLowerCase()} <Icon name="arrow" />
            </Link>
          )}
          <dl className="specs">
            {product.roomObject?.sizeLabel && (
              <div>
                <dt>Actual size</dt>
                <dd>{product.roomObject.sizeLabel}</dd>
              </div>
            )}
            {product.specs
              .filter(
                ([label]) =>
                  !product.roomObject?.sizeLabel || !["size", "dimensions", "actual size"].includes(label.toLowerCase()),
              )
              .map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
          </dl>
        </div>
      </div>
    </article>
  );
}

function readBag(products, bagKey) {
  try {
    const saved = localStorage.getItem(bagKey);
    const previousKey =
      "codex:visualization-widget-state-v2:" +
      JSON.stringify([window.location.pathname, window.location.search]);
    const values =
      saved === null && bagKey === "sunny:shop-bag"
        ? JSON.parse(localStorage.getItem(previousKey))?.privateContent?.bag : JSON.parse(saved);
    return Object.fromEntries(
      products.flatMap(({ id }) =>
        Number.isSafeInteger(values?.[id]) && values[id] > 0 ? [[id, values[id]]] : [],
      ),
    );
  } catch {
    return {};
  }
}

function Bag({ bag, products, update, onClose }) {
  const selected = products.filter((p) => bag[p.id]);
  const total = selected.reduce((sum, p) => sum + p.price * bag[p.id], 0);
  return (
    <Dialog title="Your bag" className="bag-dialog" onClose={onClose}>
      {selected.length ? (
        <>
          <ul className="bag-lines">
            {selected.map((p) => (
              <li key={p.id}>
                <img src={p.views[0].src} alt="" />
                <div className="bag-line-name">
                  <strong>{p.name}</strong>
                  <span>{price(p.price)} each</span>
                </div>
                <div className="stepper">
                  <button type="button" aria-label={"Remove one " + p.name} onClick={() => update(p, -1)}>
                    <Icon name="minus" />
                  </button>
                  <output aria-label={p.name + " quantity"}>{bag[p.id]}</output>
                  <button type="button" aria-label={"Add one " + p.name} onClick={() => update(p, 1)}>
                    <Icon name="plus" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <p className="subtotal">
            <span>Subtotal</span>
            <strong>{price(total)}</strong>
          </p>
          <p className="bag-note">Demo prices in USD.</p>
        </>
      ) : (
        <p className="empty-bag">Your bag is empty.</p>
      )}
      <button type="button" className="plain-key" onClick={onClose}>
        Keep browsing <Icon name="arrow" />
      </button>
    </Dialog>
  );
}

async function sharePhoto(source, title, onNotice, objects = []) {
  try {
    const img = new Image();
    img.src = source;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff9ef";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(img, 0, 0);
    const layers = await Promise.all(
      objects.map(async ({ object, bounds }) => {
        const photo = new Image();
        photo.src = object.src;
        await photo.decode();
        return { photo, ...bounds };
      }),
    );
    for (const { photo, x, y, width, height } of layers.sort((a, b) => a.y - b.y)) {
      context.drawImage(photo, x - width / 2, y - height, width, height);
    }
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.94));
    if (!blob) throw new Error("Image export failed");
    const file = new File([blob], title.toLowerCase().replace(/[^a-z0-9-]+/g, "-") + ".jpg", {
      type: blob.type,
    });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title });
    } else {
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      onNotice("Photo saved for Instagram");
    }
  } catch (error) {
    if (error.name !== "AbortError") onNotice("The photo could not be shared.");
  }
}

function Footer({ brandName, product, products, room, isCatalog, notice }) {
  const title = product?.name || (isCatalog ? "All products" : room.title);
  const message = title + " · " + brandName;
  const local = /^(?:.*\.)?localhost$|^127\.|^\[::1\]$/.test(window.location.hostname);
  const share = new URLSearchParams({ text: message });
  if (!local) share.set("url", window.location.href);
  const mail = new URLSearchParams({
    subject: message,
    body: message + (local ? "" : "\n" + window.location.href),
  });
  function shareInstagram() {
    const objects =
      product || room.rendered
        ? []
        : products
            .filter((p) => p.room === room.id && p.roomObject)
            .map((p) => ({ object: p.roomObject, bounds: projectObject(room, p.roomObject) }));
    return sharePhoto(product?.views[0].src || room.image, title, notice, objects);
  }
  return (
    <footer className="footer">
      <span className="price-note">
        <i aria-hidden="true" />
        Demo prices · USD
      </span>
      <div className="socials">
        <span>Share</span>
        <button
          type="button"
          title="Share a photo for Instagram"
          aria-label="Share a photo for Instagram"
          onClick={shareInstagram}
        >
          <Icon name="instagram" />
        </button>
        <a
          href={"https://twitter.com/intent/tweet?" + share}
          target="_blank"
          rel="noreferrer"
          title="Share on X"
          aria-label="Share on X"
        >
          <Icon name="x" />
        </a>
        <a
          href={"mailto:?" + mail.toString().replaceAll("+", "%20")}
          title="Share by email"
          aria-label="Share by email"
        >
          <Icon name="email" />
        </a>
      </div>
    </footer>
  );
}

function Shop() {
  const [showroom, setShowroom] = useState(null);
  const catalog = showroom?.products;
  const roomList = showroom?.rooms || rooms;
  const brand = showroom?.brand || __INITIAL_ROOM_BRAND__;
  const brandName = [brand.name, brand.suffix].filter(Boolean).join(" ");
  const bagKey = brand.id + ":shop-bag";
  const resolveRoom = (value) => roomList.find(r => r.id === value || r.id === showroom?.aliases?.[value]);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [bag, setBag] = useState({});
  const [bagOpen, openBag] = useState(false);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef(null);
  const positions = useRef(new Map());
  const location = useLocation();
  const navigate = useNavigate();
  const navType = useNavigationType();
  const products = catalog || [];
  const params = new URLSearchParams(location.search);
  const itemID = matchPath("/item/:id", location.pathname)?.params.id;
  const catalogProduct = products.find((p) => p.id === itemID);
  const routeRoom = matchPath("/room/:room", location.pathname)?.params.room;
  const query = params.get("q") || "";
  const isCatalog =
    location.pathname === "/catalog" ||
    (!itemID && (params.has("q") || params.has("view"))) ||
    routeRoom === "all";
  const filter = resolveRoom(params.get("room"))?.id || (isCatalog && !query && resolveRoom(routeRoom)?.id) || "";
  const origin = matchPath("/room/:room", (location.state?.back || "").split("?")[0])?.params.room;
  const room = resolveRoom(routeRoom) || resolveRoom(origin) || resolveRoom(catalogProduct?.room) || roomList[0];
  const placement = room.placements?.[itemID];
  const product = placement && catalogProduct ? { ...catalogProduct, roomObject: placement } : catalogProduct;
  const here = location.pathname + location.search;
  const legacyFrom = params.get("from");
  const fallback =
    legacyFrom === "all" || query
      ? catalogPath(query)
      : roomPath(resolveRoom(legacyFrom)?.id || room.id, product?.id);
  const back = itemID ? location.state?.back || fallback : here;
  const fromCatalog = back.startsWith("/catalog") || back.includes("view=") || back.includes("q=");
  const view = itemID ? "item:" + itemID : isCatalog ? "catalog" : "room:" + room.id;
  const previous = useRef({ view, location });
  const status = failed ? "We couldn’t load the products." : !catalog ? "Loading products…" : "";
  const retryLoad = failed ? () => retry((n) => n + 1) : undefined;

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    loadShowroom(rooms, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setShowroom(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!catalog) return;
    const restore = () => setBag(readBag(catalog, bagKey));
    restore();
    window.addEventListener("storage", restore);
    return () => window.removeEventListener("storage", restore);
  }, [catalog, bagKey]);
  useEffect(() => {
    document.title =
      (itemID ? product?.name || "Product" : isCatalog ? "All products" : showroom ? room.title : "Rooms") + " · " + brandName;
  }, [itemID, product?.name, isCatalog, showroom, room.title, brandName]);
  useLayoutEffect(() => {
    const prior = previous.current;
    if (prior.view !== view) {
      const returning = navType === "POP" && prior.view.startsWith("item:");
      const previousId = prior.view.slice(5);
      const target = returning
        ? document.getElementById("tile-" + previousId) || document.getElementById("detail-link-" + previousId)
        : null;
      const nextFocus = target || document.querySelector("[data-view-title]");
      if (!document.activeElement?.classList.contains("room-arrow")) nextFocus?.focus({ preventScroll: true });
      window.scrollTo({
        top: navType === "POP" ? positions.current.get(location.key) || 0 : 0,
        behavior: "instant",
      });
    }
    previous.current = { view, location };
    const save = () => positions.current.set(location.key, window.scrollY);
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [view, itemID, location, navType]);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  function announce(text) {
    clearTimeout(noticeTimer.current);
    setNotice(text);
    noticeTimer.current = setTimeout(() => setNotice(""), 2300);
  }
  function updateBag(p, delta) {
    const next = { ...readBag(products, bagKey) };
    const quantity = (next[p.id] || 0) + delta;
    if (quantity > 0) next[p.id] = quantity;
    else delete next[p.id];
    try {
      localStorage.setItem(bagKey, JSON.stringify(next));
    } catch {
      Object.assign(next, bag, { [p.id]: Math.max(0, (bag[p.id] || 0) + delta) });
    }
    setBag(next);
    if (delta > 0 && !bagOpen) announce(p.name + " added to bag");
  }
  function goBack(event) {
    if (!location.state?.back || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(-1);
  }

  const count = Object.values(bag).reduce((sum, qty) => sum + qty, 0);
  const add = (p) => updateBag(p, 1);
  return (
    <div className="shell">
      <a
        className="skip"
        href="#content"
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("content").focus();
        }}
      >
        Skip to content
      </a>
      <Header
        brand={brand}
        brandName={brandName}
        inRooms={!isCatalog && !itemID}
        inCatalog={isCatalog}
        count={count}
        openBag={() => openBag(true)}
      />
      <main id="content" tabIndex="-1">
        {itemID ? (
          product ? (
            <Detail
              key={product.id}
              product={product}
              back={back}
              backLabel={fromCatalog ? "Back to all products" : "Back to " + room.title.toLowerCase()}
              add={add}
              goBack={goBack}
              room={room}
              fromCatalog={fromCatalog}
            />
          ) : (
            <div className="empty-state" role="status">
              <h1 tabIndex="-1" data-view-title>
                {status || "Item unavailable"}
              </h1>
              {retryLoad && (
                <button className="text-button" onClick={retryLoad}>
                  Try again
                </button>
              )}
              <Link className="back-link" to="/catalog">
                All products <Icon name="arrow" />
              </Link>
            </div>
          )
        ) : isCatalog ? (
          <Catalog
            products={products}
            rooms={roomList}
            query={query}
            filter={filter}
            setFilters={(q, f) => navigate(catalogPath(q, f), { replace: true })}
            back={here}
            price={price}
            add={add}
            status={status}
            retry={retryLoad}
          />
        ) : !showroom ? (
          <div className="showroom" aria-busy={!failed}>
            <div className="room-heading">
              <p role="status">{failed ? status : "Loading rooms…"}</p>
              {retryLoad && <button className="text-button" onClick={retryLoad}>Try again</button>}
            </div>
            <div className="room-layout"><div className="scene" aria-hidden="true" /></div>
          </div>
        ) : (
          <RoomViewer
            rooms={roomList}
            notice={notice}
            room={room}
            products={products}
            selectedId={params.get("item")}
            add={add}
            price={price}
            back={here}
            status={status}
            retry={retryLoad}
            restoreExpanded={
              navType === "POP" &&
              previous.current.view.startsWith("item:") &&
              previous.current.location.state?.expanded === true
            }
          />
        )}
      </main>
      <Footer brandName={brandName} room={room} products={products} product={product} isCatalog={isCatalog} notice={announce} />
      <div className="toast" role="status" aria-live="polite" aria-atomic="true" data-visible={Boolean(notice)}>
        {notice && (
          <>
            <Icon name="check" />
            {notice}
          </>
        )}
      </div>
      {bagOpen && <Bag products={products} bag={bag} update={updateBag} onClose={() => openBag(false)} />}
    </div>
  );
}

createRoot(document.getElementById("shop")).render(
  <HashRouter>
    <Shop />
  </HashRouter>,
);
