import React from "react";
import { Link } from "react-router";
import { Icon } from "./icons";

const searchable = (text) =>
  text
    .toLocaleLowerCase()
    .replaceAll("&", " and ")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "");

export function Catalog({ products, rooms, query, filter, setFilters, back, price, add, status, retry }) {
  const words = searchable(query.trim()).split(/\s+/).filter(Boolean);
  const matches = products
    .filter((p) => {
      const locations = p.roomIds?.length ? p.roomIds : [p.room];
      if (filter && !locations.includes(filter)) return false;
      const text = searchable(
        [p.name, p.kind, ...rooms.filter(r => locations.includes(r.id)).map(r => r.name), p.terms, p.summary, p.description].join(" "),
      );
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <section className="catalog">
      <div className="catalog-title">
        <h1 tabIndex="-1" data-view-title>
          All products
        </h1>
        <p aria-live="polite">
          {matches.length} {matches.length === 1 ? "item" : "items"}
        </p>
      </div>
      <div className="catalog-tools">
        <form className="catalog-search" role="search" onSubmit={(event) => event.preventDefault()}>
          <Icon name="search" />
          <input
            id="catalog-search"
            type="search"
            aria-label="Search products"
            placeholder="Search products"
            maxLength={100}
            value={query}
            onChange={(e) => setFilters(e.target.value, filter)}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setFilters("", filter);
                document.getElementById("catalog-search").focus();
              }}
            >
              <Icon name="close" />
            </button>
          )}
        </form>
        <label className="catalog-filter">
          <span className="sr-only">Filter by room</span>
          <select value={filter} onChange={(e) => setFilters(query, e.target.value)}>
            <option value="">All rooms</option>
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
          </select>
          <Icon name="chevronDown" />
        </label>
      </div>
      {matches.length ? (
        <ul className="index-list" aria-label="Product index">
          {matches.map((p) => (
            <li key={p.id}>
              <Link className="index-link" id={"tile-" + p.id} to={"/item/" + p.id} state={{ back }}>
                <span className="index-photo">
                  <img src={p.thumbnail || p.views[0].src} alt="" loading="lazy" decoding="async" />
                </span>
                <span className="index-copy">
                  <strong>{p.name}</strong>
                  <small>{p.summary || p.description.split(/(?<=\.)\s/)[0]}</small>
                  <span className="index-price">{price(p.price)}</span>
                </span>
              </Link>
              <button
                className="index-add"
                onClick={() => add(p)}
                aria-label={"Add " + p.name + " to bag"}
                title={"Add " + p.name + " to bag"}
              >
                <Icon name="plus" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty-state" role="status">
          <p>
            {status ||
              (query || filter
                ? "No products match these filters."
                : "There are no products in the catalog yet.")}
          </p>
          {retry ? (
            <button className="text-button" onClick={retry}>
              Try again
            </button>
          ) : (
            (query || filter) && (
              <button className="text-button" onClick={() => setFilters("", "")}>
                Clear filters
              </button>
            )
          )}
        </div>
      )}
    </section>
  );
}
