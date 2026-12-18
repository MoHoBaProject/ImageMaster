"use client";

import { useEffect, useRef, useState } from "react";
import { buildPairPrompt } from "./pairHint";

const MODELS = [
  { id: "flux-2-klein-9b", label: "FLUX.2 klein 9B (recommended)" },
  { id: "lucid-origin", label: "Lucid Origin (photoreal, text only)" },
  { id: "flux-2-klein-4b", label: "FLUX.2 klein 4B (cheaper)" },
  { id: "flux-2-dev", label: "FLUX.2 dev (best FLUX quality)" },
  { id: "flux-1-schnell", label: "FLUX.1 schnell (text only, fast)" },
];

// Models that cannot take reference images
const TEXT_ONLY = ["lucid-origin", "flux-1-schnell"];

const SIZES = [
  { id: "1920x1080", label: "16:9 Full HD (1920x1080) default" },
  { id: "2048x1152", label: "16:9 max (2048x1152)" },
  { id: "1080x1920", label: "9:16 Full HD portrait (1080x1920)" },
  { id: "auto", label: "Same as input image (max 2048)" },
  { id: "2048x928", label: "20:9 (2048x928)" },
  { id: "1280x720", label: "16:9 (1280x720)" },
  { id: "1024x1024", label: "1:1 (1024x1024)" },
  { id: "2048x2048", label: "1:1 max (2048x2048)" },
  { id: "720x1280", label: "9:16 portrait (720x1280)" },
];

// Sizes that make a square image
const SQUARE_SIZES = ["1024x1024", "2048x2048"];

// Pair mode: ONE square image, then two crops you frame by hand
const PAIR_SQ = 2048;
const OUT_LAND = [2048, 1152];
const OUT_PORT = [1152, 2048];

const BG_MODES = [
  { id: "#000000", label: "Black" },
  { id: "#00ff00", label: "Green" },
  { id: "#ffffff", label: "White" },
  { id: "auto", label: "Auto (top-left pixel)" },
];

const MAX_IMAGES = 3;
const MAX_GEN = 2048; // Cloudflare max width/height

const LS_ACCOUNTS = "im_accounts";
const LS_SELECTED = "im_account_sel";

// Size sent to the API: same ratio, max side 2048, multiple of 16
function fitGen(w, h) {
  const s = Math.min(1, MAX_GEN / Math.max(w, h));
  const r = (v) => Math.max(256, Math.round((v * s) / 16) * 16);
  return [r(w), r(h)];
}

// Read the real pixel size of an image blob
function imgSize(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve([img.naturalWidth, img.naturalHeight]);
    };
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = url;
  });
}

function saveBlob(blob, name) {
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 2000);
}

// Download a blob as PNG or JPG (ext = "png" or "jpg").
// JPG has no transparency, so it gets a white background.
async function saveAs(blob, base, ext) {
  const type = ext === "png" ? "image/png" : "image/jpeg";
  let out = blob;
  if (blob.type !== type) {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Could not read image"));
      img.src = url;
    });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    if (ext === "jpg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
    }
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    out = await new Promise((resolve) => c.toBlob(resolve, type, 0.95));
  }
  if (out) saveBlob(out, `${base}.${ext}`);
}

// Make the background transparent. Removes background-colored regions that
// touch the border, plus enclosed holes bigger than hmin pixels.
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
      : [1, 3, 5].map((i) => parseInt(mode.substr(i, 2), 16));
  const soft = 30;
  const tol2 = tol * tol;
  const dist2 = (p) => {
    const a = d[p] - bg[0];
    const b = d[p + 1] - bg[1];
    const c = d[p + 2] - bg[2];
    return a * a + b * b + c * c;
  };

  const gone = new Uint8Array(w * h);
  const seen = new Uint8Array(w * h);
  let comp = [];
  let stack = [];
  const tryPush = (n) => {
    if (!seen[n] && dist2(n * 4) <= tol2) {
      seen[n] = 1;
      comp.push(n);
      stack.push(n);
    }
  };

  for (let s = 0; s < w * h; s++) {
    if (seen[s] || dist2(s * 4) > tol2) continue;
    comp = [s];
    stack = [s];
    seen[s] = 1;
    let border = false;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w;
      const y = (i / w) | 0;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border = true;
      if (x > 0) tryPush(i - 1);
      if (x < w - 1) tryPush(i + 1);
      if (y > 0) tryPush(i - w);
      if (y < h - 1) tryPush(i + w);
    }
    if (border || (holes && comp.length >= hmin)) for (const i of comp) gone[i] = 1;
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

const CHECKER = {
  backgroundImage:
    "linear-gradient(45deg,#2b2e36 25%,transparent 25%,transparent 75%,#2b2e36 75%),linear-gradient(45deg,#2b2e36 25%,#1d2026 25%,#1d2026 75%,#2b2e36 75%)",
  backgroundSize: "20px 20px",
  backgroundPosition: "0 0,10px 10px",
  borderRadius: 8,
  overflow: "hidden",
  marginTop: 10,
};

const RANGE = { width: "100%", display: "block" };

function BgRemover({ blob }) {
  const cv = useRef(null);
  const [mode, setMode] = useState("#000000");
  const [tol, setTol] = useState(45);
  const [holes, setHoles] = useState(true);
  const [hmin, setHmin] = useState(1500);

  // Re-run shortly after the last slider move so dragging stays smooth
  useEffect(() => {
    if (!blob) return;
    let dead = false;
    const img = new Image();
    const url = URL.createObjectURL(blob);
    const timer = setTimeout(() => {
      img.onload = () => {
        URL.revokeObjectURL(url);
        if (!dead && cv.current) removeBg(img, cv.current, { mode, tol, holes, hmin });
      };
      img.src = url;
    }, 150);
    return () => {
      dead = true;
      clearTimeout(timer);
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

      <div style={CHECKER}>
        <canvas ref={cv} style={{ display: "block", width: "100%", height: "auto" }} />
      </div>
      <button type="button" onClick={download}>Download transparent PNG</button>
    </>
  );
}

// Shows the square image with two draggable frames (16:9 and 9:16).
// Drag a frame to move it, use the slider to zoom it, then download both crops.
function PairCropper({ blob }) {
  const [url, setUrl] = useState("");
  const [dim, setDim] = useState([1, 1]);
  // Frame centers as fractions of the image, s = zoom (1 = biggest possible)
  const [land, setLand] = useState({ cx: 0.5, cy: 0.5, s: 1 });
  const [port, setPort] = useState({ cx: 0.5, cy: 0.5, s: 1 });
  const box = useRef(null);
  const imgRef = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    if (!blob) return;
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  const [sw, sh] = dim;

  // Frame size as a fraction of the image width / height
  function frac(kind, s) {
    return kind === "land"
      ? [s, ((s * 9) / 16) * (sw / sh)]
      : [((s * 9) / 16) * (sh / sw), s];
  }

  const clamp = (v, half) => Math.min(1 - half, Math.max(half, v));

  function place(kind, st) {
    const [wf, hf] = frac(kind, st.s);
    return { ...st, cx: clamp(st.cx, wf / 2), cy: clamp(st.cy, hf / 2) };
  }

  const setters = { land: setLand, port: setPort };
  const states = { land, port };

  function onDown(e, kind) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = box.current.getBoundingClientRect();
    drag.current = {
      kind,
      x: e.clientX,
      y: e.clientY,
      cx: states[kind].cx,
      cy: states[kind].cy,
      w: r.width,
      h: r.height,
    };
  }

  function onMove(e) {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x) / d.w;
    const dy = (e.clientY - d.y) / d.h;
    setters[d.kind]((st) => place(d.kind, { ...st, cx: d.cx + dx, cy: d.cy + dy }));
  }

  function onUp() {
    drag.current = null;
  }

  function onZoom(kind, v) {
    setters[kind]((st) => place(kind, { ...st, s: v / 100 }));
  }

  // ext = "png" or "jpg"
  function save(kind, ext) {
    const img = imgRef.current;
    if (!img) return;
    const st = states[kind];
    const [wf, hf] = frac(kind, st.s);
    const [ow, oh] = kind === "land" ? OUT_LAND : OUT_PORT;
    const c = document.createElement("canvas");
    c.width = ow;
    c.height = oh;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      img,
      (st.cx - wf / 2) * sw,
      (st.cy - hf / 2) * sh,
      wf * sw,
      hf * sh,
      0,
      0,
      ow,
      oh
    );
    const type = ext === "png" ? "image/png" : "image/jpeg";
    c.toBlob(
      (b) => {
        if (b) saveBlob(b, `imagemaster-${Date.now()}-${kind === "land" ? "landscape" : "portrait"}.${ext}`);
      },
      type,
      0.95
    );
  }

  function saveSquare(ext) {
    if (blob) saveAs(blob, `imagemaster-${Date.now()}-square`, ext).catch(() => {});
  }

  function frame(kind, color, label, z) {
    const st = states[kind];
    const [wf, hf] = frac(kind, st.s);
    return (
      <div
        onPointerDown={(e) => onDown(e, kind)}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        style={{
          position: "absolute",
          left: `${(st.cx - wf / 2) * 100}%`,
          top: `${(st.cy - hf / 2) * 100}%`,
          width: `${wf * 100}%`,
          height: `${hf * 100}%`,
          border: `3px solid ${color}`,
          background: `${color}22`,
          boxSizing: "border-box",
          cursor: "grab",
          touchAction: "none",
          zIndex: z,
        }}
      >
        <span
          style={{
            position: "absolute",
            top: 2,
            left: 4,
            fontSize: 12,
            lineHeight: 1.2,
            color: "#fff",
            background: color,
            padding: "1px 6px",
            borderRadius: 4,
          }}
        >
          {label}
        </span>
      </div>
    );
  }

  return (
    <>
      <label>Frame the crops: drag the frames</label>
      <div ref={box} style={{ position: "relative", width: "100%", lineHeight: 0, userSelect: "none", marginTop: 10 }}>
        {url && (
          <img
            ref={imgRef}
            src={url}
            alt="square result"
            draggable={false}
            onLoad={(e) => setDim([e.target.naturalWidth, e.target.naturalHeight])}
            style={{ display: "block", width: "100%", height: "auto", borderRadius: 8 }}
          />
        )}
        {frame("land", "#06b6d4", "Landscape 16:9", 1)}
        {frame("port", "#f97316", "Portrait 9:16", 2)}
      </div>

      <label>Landscape zoom: {Math.round(land.s * 100)}%</label>
      <input
        type="range"
        min="50"
        max="100"
        value={Math.round(land.s * 100)}
        style={RANGE}
        onChange={(e) => onZoom("land", +e.target.value)}
      />
      <label>Portrait zoom: {Math.round(port.s * 100)}%</label>
      <input
        type="range"
        min="50"
        max="100"
        value={Math.round(port.s * 100)}
        style={RANGE}
        onChange={(e) => onZoom("port", +e.target.value)}
      />

      <label>Download landscape (2048x1152)</label>
      <div className="acc-row">
        <button type="button" onClick={() => save("land", "png")}>PNG</button>
        <button type="button" onClick={() => save("land", "jpg")}>JPG</button>
      </div>

      <label>Download portrait (1152x2048)</label>
      <div className="acc-row">
        <button type="button" onClick={() => save("port", "png")}>PNG</button>
        <button type="button" onClick={() => save("port", "jpg")}>JPG</button>
      </div>

      <label>Download square ({PAIR_SQ}x{PAIR_SQ})</label>
      <div className="acc-row">
        <button type="button" onClick={() => saveSquare("png")}>PNG</button>
        <button type="button" onClick={() => saveSquare("jpg")}>JPG</button>
      </div>
    </>
  );
}

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(MODELS[0].id);
  const [size, setSize] = useState(SIZES[0].id);
  const [pair, setPair] = useState(false); // square image + manual landscape/portrait crops
  const [accounts, setAccounts] = useState([]);
  const [account, setAccount] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null); // null = adding a new account
  const [form, setForm] = useState({ name: "", accountId: "", token: "" });
  const [statuses, setStatuses] = useState({}); // { [id]: { s: "checking" | "ok" | "bad", msg } }
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");
  const [images, setImages] = useState([]); // [{ blob, url }]
  const [results, setResults] = useState([]); // [{ url, name, label }]
  const [resultBlob, setResultBlob] = useState(null);
  const [squareBlob, setSquareBlob] = useState(null);
  const [mode, setMode] = useState(""); // "", "single" or "pair" (what the last run made)
  const [runId, setRunId] = useState(0);
  const resultUrlsRef = useRef([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  async function saveRemote(list) {
    const res = await fetch("/api/accounts", {
      method: "PUT",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accounts: list }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Error ${res.status}`);
    }
  }

  async function load() {
    try {
      const res = await fetch("/api/accounts", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);

      let list = data.accounts || [];
      // One-time migration of old browser-only accounts to Cloudflare
      if (!list.length) {
        try {
          const old = JSON.parse(localStorage.getItem(LS_ACCOUNTS) || "[]");
          if (Array.isArray(old) && old.length) {
            await saveRemote(old);
            list = old;
            setNote(`Moved ${old.length} account(s) to Cloudflare.`);
          }
        } catch {}
      }

      const sel = localStorage.getItem(LS_SELECTED);
      setAccounts(list);
      setAccount(list.some((a) => a.id === sel) ? sel : list[0]?.id || "");
    } catch (e) {
      setNote(`Load failed: ${e.message}`);
    }
  }

  useEffect(() => {
    load();
  }, []);

  // Wipe everything cached (service workers, Cache Storage, session data,
  // local data) except the accounts, then reload the page
  async function hardRefresh() {
    setRefreshing(true);
    try {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      const keep = {};
      [LS_ACCOUNTS, LS_SELECTED].forEach((k) => {
        const v = localStorage.getItem(k);
        if (v !== null) keep[k] = v;
      });
      localStorage.clear();
      sessionStorage.clear();
      Object.entries(keep).forEach(([k, v]) => localStorage.setItem(k, v));
    } catch {}
    window.location.reload();
  }

  function persist(list) {
    setAccounts(list);
    saveRemote(list).catch((e) => setNote(`Save failed: ${e.message}`));
  }

  function selectAccount(id) {
    setAccount(id);
    try {
      localStorage.setItem(LS_SELECTED, id);
    } catch {}
  }

  function openForm(acc) {
    setEditingId(acc ? acc.id : null);
    setForm(
      acc
        ? { name: acc.name, accountId: acc.accountId, token: acc.token }
        : { name: "", accountId: "", token: "" }
    );
    setFormOpen(true);
  }

  function saveAccount() {
    const accountId = form.accountId.trim();
    const token = form.token.trim();
    if (!accountId || !token) return;
    if (editingId) {
      persist(
        accounts.map((a) =>
          a.id === editingId ? { ...a, name: form.name.trim() || a.name, accountId, token } : a
        )
      );
      setStatuses((prev) => {
        const next = { ...prev };
        delete next[editingId];
        return next;
      });
    } else {
      const id = String(Date.now());
      const name = form.name.trim() || `Account ${accounts.length + 1}`;
      persist([...accounts, { id, name, accountId, token }]);
      selectAccount(id);
    }
    setFormOpen(false);
    setEditingId(null);
  }

  function deleteAccount() {
    if (!editingId) return;
    if (!window.confirm("Delete this account?")) return;
    const list = accounts.filter((a) => a.id !== editingId);
    persist(list);
    if (account === editingId) selectAccount(list[0]?.id || "");
    setStatuses((prev) => {
      const next = { ...prev };
      delete next[editingId];
      return next;
    });
    setFormOpen(false);
    setEditingId(null);
  }

  async function checkOne(acc) {
    setStatuses((prev) => ({ ...prev, [acc.id]: { s: "checking" } }));
    let result;
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: acc.accountId, token: acc.token }),
      });
      const data = await res.json().catch(() => ({}));
      result = data.ok
        ? { s: "ok", msg: "Neurons available" }
        : { s: "bad", msg: data.error || `Error ${res.status}` };
    } catch (e) {
      result = { s: "bad", msg: e.message };
    }
    setStatuses((prev) => ({ ...prev, [acc.id]: result }));
  }

  async function checkAll() {
    if (!accounts.length) return;
    setChecking(true);
    await Promise.all(accounts.map(checkOne));
    setChecking(false);
  }

  // Copy picked files into memory right away: on Android the picked file
  // can become unreadable later (e.g. after switching apps)
  async function onFile(e) {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (!picked.length) return;
    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      setError(`Max ${MAX_IMAGES} images.`);
      return;
    }
    try {
      const added = [];
      for (const f of picked.slice(0, room)) {
        const copy = new Blob([await f.arrayBuffer()], { type: f.type || "image/jpeg" });
        added.push({ blob: copy, url: URL.createObjectURL(copy) });
      }
      setImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES));
      setError(picked.length > room ? `Max ${MAX_IMAGES} images.` : "");
    } catch {
      setError("Could not read image. Pick it again.");
    }
  }

  function removeImage(i) {
    setImages((prev) => {
      const gone = prev[i];
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((_, idx) => idx !== i);
    });
  }

  // One generation call. Returns the image as a Blob.
  async function callGen(acc, { prompt: p, model: m, width, height, blobs }) {
    const fd = new FormData();
    fd.append("prompt", p);
    fd.append("model", m);
    fd.append("width", String(width));
    fd.append("height", String(height));
    fd.append("accountId", acc.accountId);
    fd.append("token", acc.token);
    // New random seed every time so the result is never the same image again
    fd.append("seed", String(Math.floor(Math.random() * 2147483647)));
    // Original images, no resizing
    for (let i = 0; i < blobs.length; i++) {
      fd.append(`image_${i}`, blobs[i], `input_${i}.jpg`);
    }
    const res = await fetch("/api/generate", { method: "POST", body: fd, cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
    // Turn the base64 data URL into a Blob: large data: links often fail
    // to download on Android (leaves .pending-* files)
    return await (await fetch(data.image)).blob();
  }

  function addResult(blob, label) {
    const url = URL.createObjectURL(blob);
    resultUrlsRef.current.push(url);
    const ext = blob.type === "image/png" ? "png" : "jpg";
    const name = `imagemaster-${Date.now()}-${label}.${ext}`;
    setResults((prev) => [...prev, { url, name, label }]);
  }

  async function onSubmit() {
    setError("");
    setResults([]);
    setResultBlob(null);
    setSquareBlob(null);
    setMode("");
    resultUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    resultUrlsRef.current = [];

    if (!prompt.trim()) {
      setError("Write a prompt first.");
      return;
    }

    const acc = accounts.find((a) => a.id === account);
    if (!acc) {
      setError("Add an account first.");
      return;
    }

    setLoading(true);
    try {
      const refBlobs = images.map((im) => im.blob);
      // Text-only models cannot use reference images: switch to FLUX.2 dev
      const genModel = refBlobs.length && TEXT_ONLY.includes(model) ? "flux-2-dev" : model;

      if (pair) {
        // One square image; the crops are framed by hand afterwards
        const sq = await callGen(acc, {
          prompt: buildPairPrompt(prompt),
          model: genModel,
          width: PAIR_SQ,
          height: PAIR_SQ,
          blobs: refBlobs,
        });
        setSquareBlob(sq);
        setRunId((n) => n + 1);
        setMode("pair");
      } else {
        let width, height;
        if (size === "auto") {
          [width, height] = refBlobs.length ? await imgSize(refBlobs[0]) : [1920, 1080];
        } else {
          [width, height] = size.split("x").map(Number);
        }
        const [gw, gh] = fitGen(width, height);
        const blob = await callGen(acc, {
          prompt,
          model: genModel,
          width: gw,
          height: gh,
          blobs: refBlobs,
        });
        setResultBlob(blob);
        addResult(blob, "image");
        setMode("single");
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <h1>ImageMaster</h1>
      <p className="sub">Prompt only, image only, or both. Powered by Cloudflare Workers AI.</p>

      <label>Prompt</label>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="Top-down city map with roundabout, river, highway..."
      />

      <label>Reference images (optional, up to {MAX_IMAGES})</label>
      <input
        type="file"
        accept="image/*"
        multiple
        onChange={onFile}
        disabled={images.length >= MAX_IMAGES}
      />
      {images.length > 0 && (
        <div className="thumbs">
          {images.map((im, i) => (
            <div key={im.url} className="thumb">
              <img src={im.url} alt={`ref ${i}`} />
              <button type="button" className="x" onClick={() => removeImage(i)}>
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="row">
        <div>
          <label>Model</label>
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label>Size</label>
          <select value={size} onChange={(e) => setSize(e.target.value)} disabled={pair}>
            {SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      <label>
        <input
          type="checkbox"
          checked={pair}
          onChange={(e) => setPair(e.target.checked)}
        />{" "}
        Landscape + portrait pair (square image, you frame both crops)
      </label>

      <label>Account</label>
      <select value={account} onChange={(e) => selectAccount(e.target.value)}>
        {accounts.length === 0 && <option value="">No accounts yet</option>}
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>

      <div className="acc-row">
        <button className="sec" type="button" onClick={() => openForm()} disabled={checking}>
          Add
        </button>
        <button
          className="sec"
          type="button"
          onClick={checkAll}
          disabled={!accounts.length || checking}
        >
          {checking ? "Checking..." : "Check all"}
        </button>
      </div>

      {note && <div className="acc-msg">{note}</div>}

      {accounts.length > 0 && (
        <>
          <button
            className="sec acc-toggle"
            type="button"
            onClick={() => setListOpen((v) => !v)}
          >
            Accounts ({accounts.length}) {listOpen ? "▴" : "▾"}
          </button>
          {listOpen && (
            <div className="acc-list">
              {accounts.map((a) => {
                const st = statuses[a.id] || {};
                const busy = st.s === "checking";
                return (
                  <div key={a.id} className="acc-item">
                    <span className={`dot ${st.s || "idle"}`} />
                    <div className="acc-info">
                      <div>{a.name}</div>
                      {st.msg && <div className="acc-msg">{st.msg}</div>}
                    </div>
                    <button
                      className="sec"
                      type="button"
                      onClick={() => checkOne(a)}
                      disabled={busy || checking}
                    >
                      {busy ? "..." : "Check"}
                    </button>
                    <button className="sec" type="button" onClick={() => openForm(a)} disabled={checking}>
                      Edit
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {formOpen && (
        <div className="acc-form">
          <input
            type="text"
            placeholder="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <input
            type="text"
            placeholder="Account ID"
            value={form.accountId}
            onChange={(e) => setForm({ ...form, accountId: e.target.value })}
          />
          <input
            type="password"
            placeholder="API Token"
            value={form.token}
            onChange={(e) => setForm({ ...form, token: e.target.value })}
          />
          <div className="btns">
            <button
              type="button"
              onClick={saveAccount}
              disabled={!form.accountId.trim() || !form.token.trim()}
            >
              {editingId ? "Update" : "Save"}
            </button>
            {editingId && (
              <button className="sec" type="button" onClick={deleteAccount}>
                Delete
              </button>
            )}
            <button className="sec" type="button" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <button onClick={onSubmit} disabled={loading || refreshing} type="button">
        {loading ? "Generating..." : "Generate"}
      </button>
      <button className="sec" onClick={hardRefresh} disabled={loading || refreshing} type="button">
        {refreshing ? "Refreshing..." : "Refresh (clear cache)"}
      </button>

      {error && <div className="err">{error}</div>}

      {mode === "pair" && squareBlob && <PairCropper key={runId} blob={squareBlob} />}

      {mode === "single" && results.length > 0 && (
        <>
          {results.map((r) => {
            const base = r.name.replace(/\.\w+$/, "");
            return (
              <div key={r.url}>
                <img className="result" src={r.url} alt={r.label} />
                <div className="acc-row">
                  <button
                    type="button"
                    onClick={() => saveAs(resultBlob, base, "png").catch((e) => setError(e.message))}
                  >
                    Download PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => saveAs(resultBlob, base, "jpg").catch((e) => setError(e.message))}
                  >
                    Download JPG
                  </button>
                  {SQUARE_SIZES.includes(size) && (
                    <button
                      className="sec"
                      type="button"
                      onClick={() =>
                        saveAs(resultBlob, `${base}-square`, "png").catch((e) => setError(e.message))
                      }
                    >
                      Square PNG
                    </button>
                  )}
                  {SQUARE_SIZES.includes(size) && (
                    <button
                      className="sec"
                      type="button"
                      onClick={() =>
                        saveAs(resultBlob, `${base}-square`, "jpg").catch((e) => setError(e.message))
                      }
                    >
                      Square JPG
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <BgRemover blob={resultBlob} />
        </>
      )}
    </main>
  );
}
