"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

const HOLD_MS = 500;

export default function History() {
  const [ids, setIds] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState([]); // select mode is on while not empty
  const [deleting, setDeleting] = useState(false);
  const timer = useRef(null);
  const held = useRef(false); // true after a long press, to ignore its click

  async function load(from) {
    setLoading(true);
    setError("");
    try {
      const query = from ? `?cursor=${encodeURIComponent(from)}` : "";
      const res = await fetch(`/api/history${query}`, { cache: "no-store" });
      if (!res.ok) throw new Error(`Error ${res.status}`);
      const data = await res.json();
      setIds((prev) => (from ? [...prev, ...data.ids] : data.ids));
      setCursor(data.cursor);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    return () => clearTimeout(timer.current);
  }, []);

  function toggle(id) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function onDown(id) {
    clearTimeout(timer.current);
    held.current = false;
    if (selected.length || deleting) return;
    timer.current = setTimeout(() => {
      held.current = true;
      setSelected([id]);
    }, HOLD_MS);
  }

  const stopHold = () => clearTimeout(timer.current);

  function onClick(e, id) {
    if (!held.current && !selected.length) return; // normal tap opens the item
    e.preventDefault();
    if (held.current) held.current = false;
    else if (!deleting) toggle(id);
  }

  async function removeSelected() {
    if (!window.confirm(`Delete ${selected.length} item(s)?`)) return;
    setDeleting(true);
    setError("");
    let failed = 0;
    for (const id of selected) {
      try {
        const res = await fetch(`/api/history/${id}`, { method: "DELETE" });
        if (!res.ok) throw new Error();
        setIds((prev) => prev.filter((x) => x !== id));
        setSelected((prev) => prev.filter((x) => x !== id));
      } catch {
        failed++;
      }
    }
    if (failed) setError(`Could not delete ${failed} item(s).`);
    setDeleting(false);
  }

  return (
    <main className="wrap">
      <h1>History</h1>
      <p className="sub">New items can take about a minute to appear. Hold an image to select.</p>
      {error && <div className="err">{error}</div>}
      {!loading && !error && !ids.length && <p className="sub">Nothing yet.</p>}
      <div className="grid">
        {ids.map((id) => {
          const on = selected.includes(id);
          return (
            <Link
              key={id}
              href={`/history/${id}`}
              draggable={false}
              onPointerDown={() => onDown(id)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
              onClick={(e) => onClick(e, id)}
              onContextMenu={(e) => e.preventDefault()}
              style={{
                position: "relative",
                userSelect: "none",
                WebkitUserSelect: "none",
                WebkitTouchCallout: "none",
              }}
            >
              <img
                src={`/api/history/${id}/thumb`}
                alt=""
                loading="lazy"
                draggable={false}
                style={on ? { opacity: 0.5, outline: "3px solid #06b6d4" } : undefined}
              />
              {on && (
                <span
                  style={{
                    position: "absolute",
                    top: 6,
                    right: 6,
                    background: "#06b6d4",
                    color: "#fff",
                    borderRadius: "50%",
                    width: 24,
                    height: 24,
                    lineHeight: "24px",
                    textAlign: "center",
                  }}
                >
                  ✓
                </span>
              )}
            </Link>
          );
        })}
      </div>
      {loading && <p className="sub">Loading...</p>}
      {cursor && !loading && (
        <button className="sec" type="button" onClick={() => load(cursor)} disabled={deleting}>
          Load more
        </button>
      )}
      {selected.length > 0 && (
        <div className="acc-row" style={{ position: "sticky", bottom: 8, zIndex: 5 }}>
          <button type="button" onClick={removeSelected} disabled={deleting}>
            {deleting ? "Deleting..." : `Delete (${selected.length})`}
          </button>
          <button type="button" onClick={() => setSelected([])} disabled={deleting}>
            Cancel
          </button>
        </div>
      )}
    </main>
  );
}
