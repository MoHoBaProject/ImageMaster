"use client";

import { useRef, useState } from "react";
import PairCropper from "../components/PairCropper";
import { readFileBlob, imgSize, saveBlob } from "../lib/image";
import { makeZip } from "../lib/zip";

const MAX = 6;

export default function ResizePage() {
  const [items, setItems] = useState([]); // [{ id, blob, name }]
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);
  const exporters = useRef(new Map()); // id -> crop export function

  async function onFiles(e) {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (!picked.length) return;
    const room = MAX - items.length;
    const added = [];
    let msg = picked.length > room ? `Max ${MAX} images.` : "";
    for (const f of picked.slice(0, room)) {
      try {
        const blob = await readFileBlob(f);
        await imgSize(blob);
        added.push({ id: ++nextId.current, blob, name: f.name });
      } catch {
        msg = `Could not read ${f.name}. Pick it again.`;
      }
    }
    setItems((prev) => [...prev, ...added].slice(0, MAX));
    setError(msg);
  }

  function remove(id) {
    exporters.current.delete(id);
    setItems((prev) => prev.filter((it) => it.id !== id));
  }

  // ext = "png" or "jpg"
  async function downloadZip(ext) {
    setBusy(true);
    setError("");
    try {
      const files = [];
      // One at a time to save memory on phones
      for (let i = 0; i < items.length; i++) {
        const crops = await exporters.current.get(items[i].id)(ext);
        crops.forEach((c) => files.push({ name: `${i + 1}-${c.name}`, blob: c.blob }));
      }
      saveBlob(await makeZip(files), `imagemaster-${Date.now()}.zip`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="wrap">
      <h1>Resize</h1>
      <p className="sub">Landscape 16:9 and portrait 9:16 crops. Original pixels, no quality loss.</p>

      <label>Upload 1 to {MAX} images</label>
      <input type="file" accept="image/*" multiple onChange={onFiles} disabled={busy || items.length >= MAX} />

      {items.map((it, i) => (
        <section key={it.id}>
          <label>
            {i + 1}. {it.name}
          </label>
          <button className="sec" type="button" onClick={() => remove(it.id)} disabled={busy}>
            Remove
          </button>
          <PairCropper blob={it.blob} native register={(fn) => exporters.current.set(it.id, fn)} />
        </section>
      ))}

      {error && <div className="err">{error}</div>}

      {items.length > 0 && (
        <>
          <label>Download all crops as ZIP ({items.length * 2} files)</label>
          <div className="acc-row">
            <button type="button" onClick={() => downloadZip("png")} disabled={busy}>
              {busy ? "Working..." : "ZIP (PNG)"}
            </button>
            <button type="button" onClick={() => downloadZip("jpg")} disabled={busy}>
              {busy ? "Working..." : "ZIP (JPG)"}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
