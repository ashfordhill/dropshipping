import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Dialog } from "./dialog";
import { Icon } from "./icons";
import { projectObject, roomPath } from "./rooms";

const number = (index) => String(index + 1).padStart(2, "0");

function Scene({ room, items, selected, onSelect, guide, arrows, expand }) {
  const { width: sceneWidth, height: sceneHeight } = room;
  const horizontal = (pixels) => (pixels / sceneWidth) * 100 + "%";
  const vertical = (pixels) => (pixels / sceneHeight) * 100 + "%";
  const pieces = items
    .map((product, index) => ({
      product,
      index,
      object: product.roomObject,
      ...projectObject(room, product.roomObject),
    }))
    .sort((a, b) => (a.object.layer ?? a.y) - (b.object.layer ?? b.y));
  const photoLayers = room.rendered ? [] : pieces;
  const selectedPiece = pieces.find(({ product }) => product.id === selected?.id);
  const rect = ({ x, y, width, height }) => ({
    left: horizontal(x - width / 2),
    top: vertical(y - height),
    width: horizontal(width),
    height: vertical(height),
  });
  return (
    <div
      className="scene"
      style={{ aspectRatio: sceneWidth + " / " + sceneHeight, "--photo-width": sceneWidth + "px" }}
      data-room={room.id}
      data-rendered={room.rendered || undefined}
      role="group"
      aria-label={room.name + " photograph and shoppable items"}
    >
      <img
        className="scene-photo"
        src={room.image}
        width={sceneWidth}
        height={sceneHeight}
        alt={room.alt}
        fetchPriority="high"
        draggable="false"
      />
      {photoLayers
        .filter((piece) => piece.object.shadow !== false)
        .map((piece) => (
          <div
            key={piece.product.id}
            aria-hidden="true"
            className="object-shadow"
            data-profile={piece.object.shadow === "low" ? "low" : undefined}
            style={rect(piece)}
          >
            <img src={piece.object.src} alt="" draggable="false" />
            <span
              className="contact-shadow"
              style={piece.object.shadowWidth ? { width: piece.object.shadowWidth + "%" } : undefined}
            />
          </div>
        ))}
      {photoLayers.map((piece) => (
        <div key={piece.product.id} aria-hidden="true" className="scene-object" style={rect(piece)}>
          <img src={piece.object.src} alt="" draggable="false" />
        </div>
      ))}
      {pieces.map((piece) => {
        const { product, index, object } = piece;
        return (
          <button
            type="button"
            className="object-trigger"
            style={rect(piece)}
            key={product.id}
            data-item={product.id}
            aria-label={"Inspect " + product.name}
            aria-pressed={selected?.id === product.id}
            onClick={() => onSelect(product)}
          >
            {object.hitPath ? (
              <svg className="hit-shape" viewBox="0 0 64 64" preserveAspectRatio="none" aria-hidden="true">
                <path d={object.hitPath} fill="transparent" fillRule="evenodd" />
              </svg>
            ) : (
              <span className="object-hit" />
            )}
            <span
              className="pin-target"
              style={{ left: (object.pin?.[0] ?? 82) + "%", top: (object.pin?.[1] ?? 15) + "%" }}
            >
              <span className="pin">{index + 1}</span>
              <span className="pin-label">{product.name}</span>
            </span>
          </button>
        );
      })}
      {selectedPiece?.ruler && guide ? (
        <span
          className="size-rule"
          style={{
            left: horizontal(
              Math.max(
                12,
                Math.min(sceneWidth - selectedPiece.ruler - 12, selectedPiece.x - selectedPiece.ruler / 2),
              ),
            ),
            top: vertical(Math.min(sceneHeight - 54, selectedPiece.y + 24)),
            width: horizontal(selectedPiece.ruler),
          }}
        >
          <span>10 cm</span>
        </span>
      ) : null}
      {arrows}
      {expand && (
        <button className="expand-room" onClick={expand} aria-label="Enlarge room" title="Enlarge room">
          <Icon name="expand" />
        </button>
      )}
    </div>
  );
}

function centerPan(viewport, room, object) {
  const piece = object && projectObject(room, object);
  const x = piece ? piece.x / room.width : 0.5;
  const y = piece ? (piece.y - piece.height * 0.35) / room.height : 0.55;
  viewport.scrollLeft = viewport.scrollWidth * x - viewport.clientWidth / 2;
  viewport.scrollTop = viewport.scrollHeight * y - viewport.clientHeight / 2;
}

function PanViewport({ viewportRef, room, selected, children }) {
  const initialObject = useRef(selected?.roomObject);
  const drag = useRef(null);
  const moved = useRef(false);
  useEffect(() => {
    centerPan(viewportRef.current, room, initialObject.current);
  }, [viewportRef, room]);

  function start(event) {
    moved.current = false;
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const viewport = event.currentTarget;
    drag.current = { x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
  }
  function move(event) {
    if (!drag.current || !(event.buttons & 1)) return;
    const dx = event.clientX - drag.current.x;
    const dy = event.clientY - drag.current.y;
    if (!moved.current && Math.hypot(dx, dy) < 5) return;
    const viewport = event.currentTarget;
    moved.current = true;
    viewport.setPointerCapture(event.pointerId);
    viewport.scrollLeft = drag.current.left - dx;
    viewport.scrollTop = drag.current.top - dy;
  }
  function end() {
    drag.current = null;
  }
  function suppressDragClick(event) {
    if (moved.current && event.detail > 0) {
      event.preventDefault();
      event.stopPropagation();
      moved.current = false;
    }
  }
  return (
    <div
      className="scene-pan"
      ref={viewportRef}
      tabIndex="0"
      role="region"
      aria-label="Enlarged room photograph. Drag or use the arrow keys to pan."
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onClickCapture={suppressDragClick}
    >
      {children}
    </div>
  );
}

function ProductRail({
  room,
  items,
  selected,
  choose,
  clear,
  guide,
  toggleGuide,
  price,
  add,
  back,
  status,
  retry,
  focusRef,
  detailState,
}) {
  if (selected)
    return (
      <section className="room-rail inspector" aria-label="Selected product">
        <button className="rail-back" onClick={clear}>
          <Icon name="back" /> In this room <span>{items.length}</span>
        </button>
        <div className="inspect-heading" ref={focusRef} tabIndex="-1">
          <p className="eyebrow">{selected.kind}</p>
          <h2>{selected.name}</h2>
          <strong className="inspect-price">{price(selected.price)}</strong>
        </div>
        <Link
          className="inspect-photo"
          to={"/item/" + selected.id}
          state={{ back, ...detailState }}
          aria-label={"See all photos of " + selected.name}
        >
          <img src={selected.views[0].src} alt={selected.views[0].alt} />
        </Link>
        <p className="inspect-copy">{selected.summary || selected.description}</p>
        {selected.roomObject?.sizeLabel && (
          <div className="measurements">
            <span>Actual size</span>
            <strong>{selected.roomObject.sizeLabel}</strong>
            {selected.roomObject.referenceMm && <button onClick={toggleGuide} aria-pressed={guide}>
              <Icon name="ruler" />
              {guide ? "Hide" : "Show"} 10 cm guide
            </button>}
          </div>
        )}
        <button className="buy-key" onClick={() => add(selected)}>
          Add to bag <Icon name="plus" />
        </button>
        <Link
          className="details-link"
          id={detailState?.expanded ? undefined : "detail-link-" + selected.id}
          to={"/item/" + selected.id}
          state={{ back, ...detailState }}
        >
          Product details <Icon name="arrow" />
        </Link>
      </section>
    );
  return (
    <section className="room-rail" aria-label={"Products in " + room.title.toLowerCase()}>
      <div className="rail-heading">
        <h2>In this room</h2>
        <span>{items.length}</span>
      </div>
      {status ? (
        <div className="empty-state" role="status">
          <p>{status}</p>
          {retry && (
            <button className="text-button" onClick={retry}>
              Try again
            </button>
          )}
        </div>
      ) : items.length ? (
        <ol className="room-list">
          {items.map((p, index) => (
            <li key={p.id}>
              <button
                className="room-row"
                onClick={() => choose(p)}
                aria-label={"Inspect " + p.name + ", " + price(p.price)}
              >
                <span className="list-index">{number(index)}</span>
                <span className="small-photo">
                  <img src={p.thumbnail || p.views[0].src} alt="" />
                </span>
                <span className="row-copy">
                  <strong>{p.name}</strong>
                  <small>{price(p.price)}</small>
                </span>
                <Icon name="chevronRight" />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty-state">There are no products in this room yet.</p>
      )}
      <Link className="rail-catalog" to="/catalog">
        Browse all products <Icon name="arrow" />
      </Link>
    </section>
  );
}

function RoomStrip({ room, rooms }) {
  return (
    <nav className="room-strip" style={{ "--rooms": Math.min(rooms.length, 6) }} aria-label="Jump to a room">
      {rooms.map((next) => (
        <Link key={next.id} to={roomPath(next.id)} aria-current={next.id === room.id ? "page" : undefined}>
          <img src={next.thumbnail} width="75" height="50" alt="" decoding="async" />
          <span>{next.name}</span>
        </Link>
      ))}
    </nav>
  );
}

export function RoomViewer({
  room,
  rooms,
  products,
  selectedId,
  add,
  price,
  back,
  status,
  retry,
  restoreExpanded,
  notice,
}) {
  const [enlarged, enlarge] = useState(restoreExpanded);
  const [guide, setGuide] = useState(false);
  const heading = useRef(null);
  const pan = useRef(null);
  const largeHeading = useRef(null);
  const lastRoom = useRef(room.id);
  const location = useLocation();
  const navigate = useNavigate();
  const index = rooms.indexOf(room);
  const items = products
    .flatMap((p) => {
      const placement = room.placements ? room.placements[p.id] : p.room === room.id && p.roomObject;
      return placement ? [{ ...p, roomObject: placement }] : [];
    })
    .sort((a, b) => (a.roomObject.order ?? 100) - (b.roomObject.order ?? 100));
  const selected = items.find((p) => p.id === selectedId);
  const hasScale = items.some(p => p.roomObject.referenceMm);
  const adjacent = (offset) => rooms[(index + offset + rooms.length) % rooms.length];

  function choose(p, fromScene = false) {
    const url = roomPath(room.id, p.id);
    if (p.id !== selected?.id) {
      setGuide(false);
      navigate(url, {
        replace: Boolean(selected),
        state: { roomOverview: !selected || location.state?.roomOverview },
        preventScrollReset: true,
      });
    }
    if (enlarged && !fromScene && pan.current) centerPan(pan.current, room, p.roomObject);
    const narrow = window.matchMedia("(max-width: 760px)").matches;
    if (!fromScene || narrow) {
      requestAnimationFrame(() =>
        (enlarged ? largeHeading : heading).current?.focus({ preventScroll: !narrow }),
      );
    }
  }
  function clear() {
    setGuide(false);
    if (location.state?.roomOverview) navigate(-1);
    else navigate(roomPath(room.id), { replace: true, preventScrollReset: true });
    requestAnimationFrame(() => {
      const container = enlarged ? pan.current : document.querySelector(".room-layout");
      container?.querySelector('[data-item="' + CSS.escape(selected.id) + '"]')?.focus({ preventScroll: true });
    });
  }
  function keys(event) {
    if (rooms.length < 2 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || enlarged) return;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const forward = event.key === "ArrowRight";
    navigate(roomPath(adjacent(forward ? 1 : -1).id));
    requestAnimationFrame(() =>
      document.querySelector(forward ? ".room-arrow.next" : ".room-arrow.prev")?.focus({ preventScroll: true }),
    );
  }
  useEffect(() => {
    if (lastRoom.current !== room.id) {
      setGuide(false);
      enlarge(false);
      lastRoom.current = room.id;
    }
  }, [room.id]);
  function toggleGuide() {
    setGuide(!guide);
    if (!guide && window.matchMedia("(max-width: 760px)").matches) {
      requestAnimationFrame(() => {
        const container = enlarged ? pan.current : document.querySelector(".room-layout");
        container?.querySelector(".size-rule")?.scrollIntoView({ block: "nearest", inline: "nearest" });
      });
    }
  }

  const arrows = rooms.length > 1 && [-1, 1].map((offset) => {
    const next = adjacent(offset);
    return (
      <Link
        className={"room-arrow " + (offset < 0 ? "prev" : "next")}
        to={roomPath(next.id)}
        key={offset}
        aria-label={(offset < 0 ? "Previous room, " : "Next room, ") + next.name}
        title={next.name}
      >
        <Icon name={offset < 0 ? "chevronLeft" : "chevronRight"} />
      </Link>
    );
  });
  const railProps = {
    room,
    items,
    selected,
    choose,
    clear,
    guide,
    toggleGuide,
    price,
    add,
    back,
    status,
    retry,
  };
  const sceneProps = { room, items, selected, onSelect: (p) => choose(p, true), guide };
  return (
    <div className="showroom">
      <div className="room-heading">
        <div>
          <p className="eyebrow">
            <span className="section-line" />
            Room {number(index)} <span className="muted-slash">/</span> {number(rooms.length - 1)}
          </p>
          <h1 data-view-title tabIndex="-1">
            {room.title}
          </h1>
        </div>
        <p className="scene-instruction">
          <span className="example-pin" aria-hidden="true">
            1
          </span>{" "}
          Select an item to shop.
        </p>
      </div>
      <div className="room-layout" onKeyDown={keys}>
        <figure className="room-figure">
          <Scene {...sceneProps} arrows={arrows} expand={() => enlarge(true)} />
          <figcaption>
            <span>
              <i aria-hidden="true" />
              {room.caption || (room.placements ? "Room photograph" : "AI-generated room")}
              {hasScale && <> <b aria-hidden="true">·</b> Approximate scale</>}
            </span>
            {hasScale && <details className="scale-help">
              <summary>
                About scale <Icon name="info" />
              </summary>
              <p>
                {room.scaleNote || (room.rendered
                  ? "The 10 cm guide uses a product dimension or a nearby room feature at the item’s depth."
                  : "Product photos are sized using the " +
                    room.reference.toLowerCase() +
                    " as a reference. Select an item for its measurements and a 10 cm guide at its position.")}
              </p>
            </details>}
          </figcaption>
        </figure>
        <ProductRail {...railProps} focusRef={heading} />
      </div>
      {rooms.length > 1 && <RoomStrip room={room} rooms={rooms} />}
      {enlarged && (
        <Dialog title={room.title} className="scene-dialog" onClose={() => enlarge(false)}>
          <div className="large-scene-layout">
            <PanViewport viewportRef={pan} room={room} selected={selected}>
              <Scene {...sceneProps} />
            </PanViewport>
            <ProductRail {...railProps} focusRef={largeHeading} detailState={{ expanded: true }} />
          </div>
          <div className="modal-notice" role="status" aria-live="polite">
            {notice}
          </div>
        </Dialog>
      )}
    </div>
  );
}
