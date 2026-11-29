import React, { useRef, useState } from "react";
import { Dialog } from "./dialog";
import { Icon } from "./icons";

export function Gallery({ product }) {
  const [index, select] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [magnified, setMagnified] = useState(false);
  const strip = useRef(null);
  const view = product.views[index];

  function move(event, focusedIndex) {
    const last = product.views.length - 1;
    const targets = { ArrowRight: (focusedIndex + 1) % (last + 1), ArrowLeft: (focusedIndex + last) % (last + 1), Home: 0, End: last };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    select(targets[event.key]);
    strip.current.children[targets[event.key]].focus();
  }

  return <section className="gallery" aria-label="Product photos">
    <button type="button" className="hero-photo" onClick={() => { setMagnified(false); setExpanded(true); }} aria-label={"Enlarge photo: " + view.alt}>
      <img src={view.src} alt={view.alt}/>
      <span className="enlarge"><Icon name="zoom"/></span>
    </button>
    <div className="thumbnails" ref={strip} role="group" aria-label="Choose a product photo">
      {product.views.map((photo, i) => <button key={photo.src} type="button" aria-label={photo.label + " — " + photo.alt}
        title={photo.label} aria-pressed={i === index} onClick={() => select(i)} onKeyDown={event => move(event, i)}>
        <img src={photo.src} alt=""/>
      </button>)}
    </div>
    {expanded && <Dialog title={product.name} className="lightbox" onClose={() => setExpanded(false)}>
      <div className="lightbox-scroll" tabIndex={0} aria-label="Enlarged product photo">
        <button className="lightbox-image" type="button" data-magnified={magnified} onClick={() => setMagnified(!magnified)}
          aria-label={magnified ? "Fit photo to screen" : "Magnify photo"} aria-pressed={magnified}>
          <img src={view.src} alt={view.alt}/>
        </button>
      </div>
    </Dialog>}
  </section>;
}
