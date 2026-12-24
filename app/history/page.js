"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function History() {
  const [ids, setIds] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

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
  }, []);

  return (
    <main className="wrap">
      <h1>History</h1>
      <p className="sub">New items can take about a minute to appear.</p>
      {error && <div className="err">{error}</div>}
      {!loading && !error && !ids.length && <p className="sub">Nothing yet.</p>}
      <div className="grid">
        {ids.map((id) => (
          <Link key={id} href={`/history/${id}`}>
            <img src={`/api/history/${id}/thumb`} alt="" loading="lazy" />
          </Link>
        ))}
      </div>
      {loading && <p className="sub">Loading...</p>}
      {cursor && !loading && (
        <button className="sec" type="button" onClick={() => load(cursor)}>
          Load more
        </button>
      )}
    </main>
  );
}
