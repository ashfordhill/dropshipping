import React, { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, matchPath, useLocation, useNavigate, useNavigationType } from "react-router";
import { Dialog } from "./dialog";
import { Gallery } from "./gallery";
import { Icon } from "./icons";
import { RoomMap, floorPlan } from "./room-map";
import { rooms, roomPath, shelfTitle } from "./rooms";
import "./shop.css";
import "./floor-plan.css";

const bagKey = "sunny:shop-bag";
const formatUSD = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const price = cents => formatUSD.format(cents / 100);
const smallScreen = window.matchMedia("(max-width: 560px)");
function onScreenChange(notify) {
  smallScreen.addEventListener("change", notify);
  return () => smallScreen.removeEventListener("change", notify);
}

function Header({ query, onSearch, count, onBag }) {
  const input = useRef(null);
  return <header className="topbar">
    <Link className="brand" to={roomPath()} title="Sunny Demo Co. home">
      <span className="wordmark">Sunny</span>{" "}<span className="brand-suffix">Demo <br/>Co.</span>
    </Link>
    <div className="toolbar">
      <form role="search" className="search" onSubmit={event => { event.preventDefault(); input.current.blur(); }}>
        <Icon name="search"/>
        <input type="search" ref={input} aria-label="Search all products" placeholder="Search the shop" maxLength="90"
          value={query} onChange={event => onSearch(event.target.value)}/>
        {query && <button type="button" aria-label="Clear search" onClick={() => { onSearch(""); input.current.focus(); }}><Icon name="close"/></button>}
      </form>
      <button className="bag-key" type="button" onClick={onBag} aria-haspopup="dialog" aria-label={"Bag " + count + (count === 1 ? " item" : " items")}>
        <Icon name="bag"/><span className="bag-label">Bag</span>{" "}<span className="bag-count">{count}</span>
      </button>
    </div>
  </header>;
}

function LayoutSwitch({ view, setView }) {
  return <div className="view-switch" role="group" aria-label="Product layout">
    {["grid", "list"].map(value => <button key={value} type="button" aria-label={value === "grid" ? "Tile view" : "List view"}
      title={value === "grid" ? "Tile view" : "List view"} aria-pressed={view === value} onClick={() => setView(value)}><Icon name={value}/></button>)}
  </div>;
}

function Browse({ room, query, products, layout, setLayout, add, pending, failed, retry, clear }) {
  const term = query.trim().toLocaleLowerCase();
  const words = term.replaceAll("&", " and ").trim().split(/\s+/);
  const matches = products.filter(product => {
    if (!term) return room === "all" || product.room === room;
    const text = [product.name, product.kind, rooms[product.room]?.name, product.terms].join(" ").toLocaleLowerCase().replaceAll("&", " and ");
    return words.every(word => text.includes(word));
  });
  return <section className="browse">
    <div className="shelf-heading">
      <div><h1 tabIndex="-1" data-view-title>{term ? "Search results" : shelfTitle(room)}<i>.</i></h1>
        {!pending && !failed && <p className="shelf-count">{matches.length} {matches.length === 1 ? "product" : "products"}{term && <> for “{query.trim()}”</>}</p>}
      </div>
      <LayoutSwitch view={layout} setView={setLayout}/>
    </div>
    {matches.length ? <ul className={"product-list " + layout} data-shelf={room} aria-label={term ? "Search results" : shelfTitle(room)}>
      {matches.map(p => {
        const from = new URLSearchParams();
        if (term || room === "all") from.set("from", room);
        if (term) from.set("q", query);
        const suffix = from.size ? "?" + from : "";
        const photo = p.views[0];
        return <li key={p.id} className="product-tile" data-tone={p.tone}>
          <Link id={"tile-" + p.id} className="tile-link" to={"/item/" + p.id + suffix} state={{ back: roomPath(room, query) }} aria-label={"View " + p.name + ", " + price(p.price)}>
            <span className="tile-photo" data-scene={Boolean(p.scene)}><img src={p.thumbnail || photo.src} alt={photo.alt} loading="lazy" decoding="async"/></span>
            <span className="tile-copy"><span className="tile-name">{p.name}</span><span className="tile-price">{price(p.price)}</span></span>
          </Link>
          <button className="mini-add" type="button" aria-label={"Add " + p.name + " to bag"} title={"Add " + p.name + " to bag"} onClick={() => add(p)}><Icon name="plus"/></button>
        </li>;
      })}
    </ul> : <div className="empty-shelf" role="status">
      {pending ? <p>Loading the shelf…</p> : failed ? <><p>We couldn’t load the catalog.</p><button className="plain-key" onClick={retry}>Try again</button></> :
        <><p>{term ? "No products match your search." : "This shelf is empty."}</p>{term && <button className="plain-key" onClick={clear}>Clear search</button>}</>}
    </div>}
  </section>;
}

function Detail({ product, back, backLabel, add, goBack }) {
  return <article className="detail">
    <Link to={back} onClick={goBack} className="back-link"><Icon name="back"/> {backLabel}</Link>
    <div className="product-layout">
      <div className="product-title">
        <p className="product-kind">{product.kind}</p>
        <h1 tabIndex="-1" data-view-title>{product.name}<i>.</i></h1>
        <span className="detail-price">{price(product.price)}</span>
      </div>
      <Gallery key={product.id} product={product}/>
      <div className="purchase">
        <p className="description">{product.description}</p>
        <button type="button" className="buy-key" onClick={() => add(product)}>Add to bag <Icon name="plus"/></button>
        <dl className="specs">{product.specs.map(([label, value]) =>
          <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </div>
    </div>
  </article>;
}

function readBag(products) {
  try {
    const saved = localStorage.getItem(bagKey);
    const previousKey = "codex:visualization-widget-state-v2:" + JSON.stringify([window.location.pathname, window.location.search]);
    const values = saved === null ? JSON.parse(localStorage.getItem(previousKey))?.privateContent?.bag : JSON.parse(saved);
    return Object.fromEntries(products.flatMap(({ id }) => Number.isSafeInteger(values?.[id]) && values[id] > 0 ? [[id, values[id]]] : []));
  } catch { return {}; }
}

function Bag({ bag, products, update, onClose }) {
  const selected = products.filter(p => bag[p.id]);
  const total = selected.reduce((sum, p) => sum + p.price * bag[p.id], 0);
  return <Dialog title="Your bag" className="bag-dialog" onClose={onClose}>
    {selected.length ? <>
      <ul className="bag-lines">{selected.map(p => <li key={p.id}>
        <img src={p.views[0].src} alt=""/>
        <div className="bag-line-name"><strong>{p.name}</strong><span>{price(p.price)} each</span></div>
        <div className="stepper">
          <button type="button" aria-label={"Remove one " + p.name} onClick={() => update(p, -1)}><Icon name="minus"/></button>
          <output aria-label={p.name + " quantity"}>{bag[p.id]}</output>
          <button type="button" aria-label={"Add one " + p.name} onClick={() => update(p, 1)}><Icon name="plus"/></button>
        </div>
      </li>)}</ul>
      <p className="subtotal"><span>Subtotal</span><strong>{price(total)}</strong></p><p className="bag-note">Demo prices in USD.</p>
    </> : <p className="empty-bag">Your bag is empty.</p>}
    <button type="button" className="plain-key" onClick={onClose}>Keep browsing <Icon name="arrow"/></button>
  </Dialog>;
}

async function sharePhoto(source, title, onNotice) {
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
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .94));
    if (!blob) throw new Error("Image export failed");
    const file = new File([blob], title.toLowerCase().replace(/[^a-z0-9-]+/g, "-") + ".jpg", { type: blob.type });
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

function Footer({ product, room, notice }) {
  const title = product?.name || shelfTitle(room);
  const message = title + " · Sunny Demo Co.";
  const local = /^(?:.*\.)?localhost$|^127\.|^\[::1\]$/.test(window.location.hostname);
  const share = new URLSearchParams({ text: message });
  if (!local) share.set("url", window.location.href);
  const mail = new URLSearchParams({ subject: message, body: message + (local ? "" : "\n" + window.location.href) });
  return <footer className="footer">
    <span className="price-note"><i aria-hidden="true"/>Demo prices · USD</span><span className="footer-rule" aria-hidden="true"/>
    <div className="socials"><span>Share</span>
      <button type="button" title="Share a photo for Instagram" aria-label="Share a photo for Instagram"
        onClick={() => sharePhoto(product?.views[0].src || floorPlan, title, notice)}><Icon name="instagram"/></button>
      <a href={"https://twitter.com/intent/tweet?" + share} target="_blank" rel="noreferrer" title="Share on X" aria-label="Share on X"><Icon name="x"/></a>
      <a href={"mailto:?" + mail.toString().replaceAll("+", "%20")} title="Share by email" aria-label="Share by email"><Icon name="email"/></a>
    </div>
  </footer>;
}

function Shop() {
  const [catalog, setCatalog] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [bag, setBag] = useState({});
  const [bagOpen, openBag] = useState(false);
  const [notice, setNotice] = useState("");
  const noticeTimer = useRef(null);
  const [preferredLayout, setLayout] = useState(() => {
    try { return localStorage.getItem("sunny:layout"); } catch { return null; }
  });
  const compact = useSyncExternalStore(onScreenChange, () => smallScreen.matches);
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const stock = useRef(null);
  const scrollPositions = useRef(new Map());
  const products = catalog || [];
  const params = new URLSearchParams(location.search);
  const query = params.get("q") || "";
  const itemID = matchPath("/item/:id", location.pathname)?.params.id;
  const product = products.find(p => p.id === itemID);
  const routeRoom = matchPath("/room/:room", location.pathname)?.params.room;
  const origin = params.get("from");
  let room = Object.hasOwn(rooms, routeRoom) ? routeRoom : "all";
  if (itemID) room = origin === "all" || Object.hasOwn(rooms, origin) ? origin : product?.room || "all";
  const defaultLayout = room === "all" && !compact ? "grid" : "list";
  const layout = ["grid", "list"].includes(preferredLayout) ? preferredLayout : defaultLayout;
  const back = roomPath(room, query);
  const previousView = useRef(location.pathname);

  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch("/catalog.json", { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error("Catalog unavailable");
      const items = await response.json();
      if (!Array.isArray(items)) throw new Error("Invalid catalog");
      setCatalog(items);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(() => {
    if (!catalog) return;
    const restore = () => setBag(readBag(catalog));
    restore();
    window.addEventListener("storage", restore);
    return () => window.removeEventListener("storage", restore);
  }, [catalog]);
  useEffect(() => {
    const title = product?.name || (query.trim() ? "Search results" : shelfTitle(room));
    document.title = title + " · Sunny Demo Co.";
  }, [product, query, room]);
  useLayoutEffect(() => {
    const pane = stock.current;
    const positions = scrollPositions.current;
    const pathChanged = previousView.current !== location.pathname;
    if (pathChanged && document.activeElement?.type !== "search") {
      const previousItem = matchPath("/item/:id", previousView.current)?.params.id;
      const returnLink = navigationType === "POP" && previousItem ? document.getElementById("tile-" + previousItem) : null;
      (returnLink || pane.querySelector("[data-view-title]"))?.focus({ preventScroll: true });
    }
    const saved = navigationType === "POP" ? positions.get(location.key) : null;
    pane.scrollTop = saved?.pane || 0;
    window.scrollTo({ top: saved?.page || 0, behavior: "instant" });
    previousView.current = location.pathname;
    const rememberPosition = () => positions.set(location.key, { pane: pane.scrollTop, page: window.scrollY });
    pane.addEventListener("scroll", rememberPosition, { passive: true });
    window.addEventListener("scroll", rememberPosition, { passive: true });
    return () => {
      pane.removeEventListener("scroll", rememberPosition);
      window.removeEventListener("scroll", rememberPosition);
    };
  }, [location.key, location.pathname, navigationType]);
  useEffect(() => () => clearTimeout(noticeTimer.current), []);

  function announce(text) {
    clearTimeout(noticeTimer.current);
    setNotice(text);
    noticeTimer.current = setTimeout(() => setNotice(""), 2300);
  }
  function updateBag(p, delta) {
    const next = { ...readBag(products) };
    const quantity = (next[p.id] || 0) + delta;
    if (quantity > 0) next[p.id] = quantity;
    else delete next[p.id];
    try { localStorage.setItem(bagKey, JSON.stringify(next)); } catch {
      Object.assign(next, bag, { [p.id]: Math.max(0, (bag[p.id] || 0) + delta) });
    }
    setBag(next);
    if (delta > 0 && !bagOpen) announce(p.name + " added to bag");
  }
  function onSearch(value) {
    navigate(roomPath(room, value), { replace: !itemID && Boolean(query) });
  }
  function goBack(event) {
    if (location.state?.back !== back || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(-1);
  }
  function changeLayout(value) {
    setLayout(value);
    try { localStorage.setItem("sunny:layout", value); } catch {}
  }

  const count = Object.values(bag).reduce((sum, qty) => sum + qty, 0);
  return <div className="shell" data-detail={Boolean(product)}>
    <a className="skip" href="#stock" onClick={event => { event.preventDefault(); document.getElementById("stock").focus(); }}>Skip to products</a>
    <Header query={query} onSearch={onSearch} count={count} onBag={() => openBag(true)}/>
    <div className="shop-body">
      <RoomMap active={product?.room || (query.trim() ? null : room)} products={products}/>
      <main ref={stock} id="stock" className="stock" tabIndex="-1">
        {product ? <Detail key={product.id} product={product} back={back} backLabel={query ? "Back to results" : room === "all" ? "Back to all products" : "Back to " + rooms[room].name} goBack={goBack} add={p => updateBag(p, 1)}/> :
          itemID && catalog ? <section className="empty-shelf"><h1 tabIndex="-1" data-view-title>Item unavailable</h1><Link className="back-link" to={back}>Back to the shelf <Icon name="arrow"/></Link></section> :
          <Browse room={room} query={query} products={products} layout={layout} setLayout={changeLayout} add={p => updateBag(p, 1)} pending={!catalog && !failed}
            failed={failed} retry={() => retry(n => n + 1)} clear={() => onSearch("")}/>}
      </main>
    </div>
    <Footer product={product} room={room} notice={announce}/>
    <div className="toast" role="status" aria-live="polite" aria-atomic="true" data-visible={Boolean(notice)}>{notice && <><Icon name="check"/>{notice}</>}</div>
    {bagOpen && <Bag products={products} bag={bag} update={updateBag} onClose={() => openBag(false)}/>}
  </div>;
}

createRoot(document.getElementById("shop")).render(<HashRouter><Shop/></HashRouter>);
