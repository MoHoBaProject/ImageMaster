"use client";

import { useRef, useState } from "react";
import PairCropper from "../components/PairCropper";
import { readFileBlob, imgSize, saveBlob } from "../lib/image";
import { makeZip } from "../lib/zip";

const MAX = 7;

// "office-desk-night" -> "office-desk-202611241155" (local time)
function zipName(name) {
  const cut = name.lastIndexOf("-");
  const base = cut > 0 ? name.slice(0, cut) : name;
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes()]
    .map(pad)
    .join("");
  return `${base}-${stamp}.zip`;
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image"));
    };
    img.src = url;
  });
}

export default function ResizePage() {
  const [items, setItems] = useState([]); // [{ id, blob, name }], name has no extension
  const [refId, setRefId] = useState(null); // image used for framing
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nextId = useRef(0);
  const exporter = useRef(null);

  const current = items.find((it) => it.id === refId) || items[0];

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
        added.push({ id: ++nextId.current, blob, name: f.name.replace(/\.[^.]+$/, "") });
      } catch {
        msg = `Could not read ${f.name}. Pick it again.`;
      }
    }
    setItems((prev) => [...prev, ...added].slice(0, MAX));
    setError(msg);
  }

  // ext = "png" or "jpg"
  async function downloadZip(ext) {
    setBusy(true);
    setError("");
    try {
      const files = [];
      const used = new Set();
      // One at a time to save memory on phones
      for (const it of items) {
        const crops = await exporter.current(ext, await loadImage(it.blob));
        let base = it.name;
        for (let n = 2; used.has(base); n++) base = `${it.name}-${n}`;
        used.add(base);
        crops.forEach((c) => files.push({ name: `${base}-${c.tag}.${ext}`, blob: c.blob }));
      }
      saveBlob(await makeZip(files), zipName(items[0].name));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="wrap">
      <h1>Resize</h1>
      <p className="sub">Frame one image; the same 16:9 and 9:16 crops apply to all.</p>

      <label>Upload 1 to {MAX} images</label>
      <input type="file" accept="image/*" multiple onChange={onFiles} disabled={busy || items.length >= MAX} />

      {current && (
        <>
          <label>Image used for framing</label>
          <select value={current.id} onChange={(e) => setRefId(+e.target.value)} disabled={busy}>
            {items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name}
              </option>
            ))}
          </select>
          <button
            className="sec"
            type="button"
            disabled={busy}
            onClick={() => setItems((prev) => prev.filter((it) => it.id !== current.id))}
          >
            Remove this image
          </button>

          <PairCropper
            key={current.id}
            blob={current.blob}
            name={current.name}
            native
            register={(fn) => (exporter.current = fn)}
          />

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

      {error && <div className="err">{error}</div>}
    </main>
  );
}
