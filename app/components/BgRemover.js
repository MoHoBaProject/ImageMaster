"use client";

import { useEffect, useRef, useState } from "react";
import { saveBlob, RANGE } from "../lib/image";

const BG_MODES = [
  { id: "#000000", label: "Black" },
  { id: "#00ff00", label: "Green" },
  { id: "#ffffff", label: "White" },
  { id: "auto", label: "Auto (top-left pixel)" },
];

const CHECKER = {
  backgroundImage:
    "linear-gradient(45deg,#2b2e36 25%,transparent 25%,transparent 75%,#2b2e36 75%),linear-gradient(45deg,#2b2e36 25%,#1d2026 25%,#1d2026 75%,#2b2e36 75%)",
  backgroundSize: "20px 20px",
  backgroundPosition: "0 0,10px 10px",
  borderRadius: 8,
  overflow: "hidden",
  marginTop: 10,
};

// Make the background transparent at the full original size.
// Removes background-colored regions that touch the border,
// plus enclosed holes bigger than hmin pixels.
function removeBg(img, canvas, { mode, tol, holes, hmin }) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const im = ctx.getImageData(0, 0, w, h);
  const d = im.data;

  const bg =
    mode === "auto"
      ? [d[0], d[1], d[2]]
      : [1, 3, 5].map((i) => parseInt(mode.slice(i, i + 2), 16));
  const soft = 30;
  const tol2 = tol * tol;
  const dist2 = (p) => {
    const a = d[p] - bg[0];
    const b = d[p + 1] - bg[1];
    const c = d[p + 2] - bg[2];
    return a * a + b * b + c * c;
  };

  const total = w * h;
  const gone = new Uint8Array(total);
  const seen = new Uint8Array(total);
  const queue = new Int32Array(total);
  let tail = 0;
  const tryPush = (n) => {
    if (!seen[n] && dist2(n * 4) <= tol2) {
      seen[n] = 1;
      queue[tail++] = n;
    }
  };

  for (let s = 0; s < total; s++) {
    if (seen[s] || dist2(s * 4) > tol2) continue;
    let head = 0;
    tail = 0;
    queue[tail++] = s;
    seen[s] = 1;
    let border = false;
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      const y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      if (x > 0) tryPush(i - 1);
      if (x < w - 1) tryPush(i + 1);
      if (y > 0) tryPush(i - w);
      if (y < h - 1) tryPush(i + w);
    }
    if (border || (holes && tail >= hmin)) {
      for (let k = 0; k < tail; k++) gone[queue[k]] = 1;
    }
  }

  // Soft edge for pixels touching the removed area
  const edge = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (gone[i]) continue;
      if (
        (x > 0 && gone[i - 1]) ||
        (x < w - 1 && gone[i + 1]) ||
        (y > 0 && gone[i - w]) ||
        (y < h - 1 && gone[i + w])
      ) {
        const dd = Math.sqrt(dist2(i * 4));
        if (dd < tol + soft) edge.push([i, Math.max(0, (dd - tol) / soft)]);
      }
    }
  }
  for (let i = 0; i < gone.length; i++) if (gone[i]) d[i * 4 + 3] = 0;
  for (const [i, a] of edge) d[i * 4 + 3] = Math.round(a * 255);
  ctx.putImageData(im, 0, 0);
}

export default function BgRemover({ blob }) {
  const cv = useRef(null);
  const [mode, setMode] = useState("#000000");
  const [tol, setTol] = useState(45);
  const [holes, setHoles] = useState(true);
  const [hmin, setHmin] = useState(1500);
  const [err, setErr] = useState("");

  // Re-run shortly after the last slider move so dragging stays smooth
  useEffect(() => {
    if (!blob) return;
    let dead = false;
    const img = new Image();
    const url = URL.createObjectURL(blob);
    const timer = setTimeout(() => {
      img.onload = () => {
        URL.revokeObjectURL(url);
        if (dead || !cv.current) return;
        try {
          removeBg(img, cv.current, { mode, tol, holes, hmin });
          setErr("");
        } catch {
          setErr("This image is too big for this device.");
        }
      };
      img.onerror = () => {
        if (!dead) setErr("Could not read image.");
      };
      img.src = url;
    }, 150);
    return () => {
      dead = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    };
  }, [blob, mode, tol, holes, hmin]);

  function download() {
    if (!cv.current) return;
    cv.current.toBlob((b) => {
      if (b) saveBlob(b, `imagemaster-nobg-${Date.now()}.png`);
    }, "image/png");
  }

  return (
    <>
      <label>Remove background</label>
      <select value={mode} onChange={(e) => setMode(e.target.value)}>
        {BG_MODES.map((m) => (
          <option key={m.id} value={m.id}>{m.label}</option>
        ))}
      </select>

      <label>Sensitivity: {tol}</label>
      <input
        type="range"
        min="5"
        max="150"
        value={tol}
        style={RANGE}
        onChange={(e) => setTol(+e.target.value)}
      />

      <label>
        <input
          type="checkbox"
          checked={holes}
          onChange={(e) => setHoles(e.target.checked)}
        />{" "}
        Remove enclosed holes
      </label>
      <label>Min hole size: {hmin}px</label>
      <input
        type="range"
        min="200"
        max="20000"
        step="100"
        value={hmin}
        disabled={!holes}
        style={RANGE}
        onChange={(e) => setHmin(+e.target.value)}
      />

      {err && <div className="err">{err}</div>}

      <div style={CHECKER}>
        <canvas ref={cv} style={{ display: "block", width: "100%", height: "auto" }} />
      </div>
      <button type="button" onClick={download}>Download transparent PNG</button>
    </>
  );
}
