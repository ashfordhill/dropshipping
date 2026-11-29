import React, { useRef, useState } from "react";
import { Link } from "react-router";
import { rooms, roomPath } from "./rooms";
import { Icon } from "./icons";
import floorPlan from "./assets/expanded-floor.webp";

const stations = Object.entries(rooms);
export { floorPlan };

export function RoomMap({ active, products, view }) {
  const [expanded, setExpanded] = useState(active === "all" || !active);
  const [hovered, setHovered] = useState(null);
  const toggle = useRef(null);
  const counts = {};
  for (const product of products) counts[product.room] = (counts[product.room] || 0) + 1;

  function selectRoom() {
    setHovered(null);
    if (toggle.current?.getClientRects().length) {
      setExpanded(false);
      toggle.current.focus({ preventScroll: true });
    }
  }
  function linkProps(id) {
    return {
      to: roomPath(id, "", view), onClick: selectRoom,
      onPointerEnter: () => setHovered(id), onPointerLeave: () => setHovered(null),
      onFocus: () => setHovered(id), onBlur: () => setHovered(null),
    };
  }
  function labelProps(id) {
    const count = counts[id] || 0;
    return {
      ...linkProps(id), "aria-current": active === id ? "page" : undefined,
      "aria-label": rooms[id].name + " " + count + (count === 1 ? " product" : " products"),
    };
  }

  return <nav className="directory studio-map" data-open={expanded} aria-label="Shop by room">
    <div className="map-heading">
      <h2>Shop by room</h2>
      <button ref={toggle} type="button" className="map-toggle" aria-controls="room-drawing" aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}>
        Shop by room <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
      </button>
      <Link to={roomPath("all", "", view)} className="shop-all" aria-current={active === "all" ? "page" : undefined} onClick={selectRoom}>
        <Icon name="grid"/> All products
      </Link>
    </div>
    <div className="map-field" id="room-drawing">
      <svg viewBox="0 0 1024 1536" className="floor-drawing" role="group" aria-label="Illustrated shop floor">
        <image href={floorPlan} width="1024" height="1536" aria-hidden="true"/>
        {stations.map(([id, area]) => <Link key={id} {...linkProps(id)} className="map-object" tabIndex={-1} aria-hidden="true">
          <path className="room-outline" data-lit={id === hovered} d={area.outline}/>
        </Link>)}
        <g pointerEvents="none" aria-hidden="true">
          {stations.map(([id, area]) => <g key={id}>
            <path className="leader-shadow" d={area.leader}/><path className="leader" d={area.leader}/>
            <circle className="pin" data-active={active === id} cx={area.pin[0]} cy={area.pin[1]} r="9"/>
          </g>)}
        </g>
        {stations.map(([id, area]) => {
          const [x, y, width] = area.sign;
          return <Link key={id} {...labelProps(id)} className="map-room" data-lit={id === hovered}>
            <g className="map-label" transform={'translate(' + x + ' ' + (y - 31) + ')'} aria-hidden="true">
              <rect className="sign-shadow" y="4" width={width} height="62" rx="9"/>
              <rect className="sign" width={width} height="62" rx="9"/>
              <text x="16" y="43">{area.name}</text>
              <g className="sign-icon" transform={'translate(' + (width - 29) + ' 32)'}>
                <path d={active === id ? "m-8 0 6 6L9-8" : "M-9 0H9m-6-6 6 6-6 6"}/>
              </g>
            </g>
          </Link>;
        })}
      </svg>
      <ul className="map-legend">
        {stations.map(([id, area]) => <li key={id}><Link {...labelProps(id)}>
          <span>{area.name}</span>{" "}<span className="legend-count" aria-hidden="true">{counts[id] || 0}</span>
        </Link></li>)}
      </ul>
    </div>
  </nav>;
}
