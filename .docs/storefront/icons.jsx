import React from "react";

const strokes = {
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  bag: <><path d="M5 8h14l1 12H4L5 8Z"/><path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2"/></>,
  plus: <path d="M12 5v14M5 12h14"/>,
  minus: <path d="M5 12h14"/>,
  arrow: <path d="M4 12h15m-6-6 6 6-6 6"/>,
  back: <path d="M20 12H5m6-6-6 6 6 6"/>,
  check: <path d="m4.5 12 4.5 4.5L19.5 6"/>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  grid: <>{[[4,4],[14,4],[4,14],[14,14]].map(([x,y]) => <rect key={x+":"+y} x={x} y={y} width="6" height="6" rx="1.3"/>)}</>,
  list: <><path d="M10 6h10M10 12h10M10 18h10"/>{[6,12,18].map(y => <circle key={y} cx="4.5" cy={y} r="0.8"/>)}</>,
  rooms: <><path d="m3 10 9-7 9 7M5 9v11h14V9"/><path d="M10 20v-6h4v6"/></>,
  zoom: <><circle cx="10" cy="10" r="6.5"/><path d="m15 15 5.5 5.5M7.5 10h5M10 7.5v5"/></>,
  instagram: <><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.4" cy="6.8" r=".8" fill="currentColor" stroke="none"/></>,
  x: <path fill="currentColor" stroke="none" d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>,
  email: <><rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="m4 7 8 6 8-6"/></>,
};

export function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{strokes[name]}</svg>;
}
