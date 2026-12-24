"use client";

import { useEffect, useRef, useState } from "react";
import { saveBlob, saveAs, RANGE } from "../lib/image";

// Pair mode: ONE square image, then two crops you frame by hand
export const PAIR_SQ = 2048;
const OUT_LAND = [2048, 1152];
const OUT_PORT = [1152, 2048];

// Inner guide insets: "vertical horizontal" (not exported)
const SAFE = { land: "10% 5%", port: "5% 10%" };

// Frame size as a fraction of the image width / height.
// s = 1 is the biggest frame of that ratio that fits inside the image.
function frameFrac(kind, s, sw, sh) {
  const r = kind === "land" ? 16 / 9 : 9 / 16; // width / height
  const maxW = Math.min(sw, sh * r);
  const w = s * maxW;
  const h = w / r;
  return [w / sw, h / sh];
}

// Native crop: whole pixels, exact 16:9 or 9:16, no resampling
function cropRect(kind, st, sw, sh) {
  const [a, b] = kind === "land" ? [16, 9] : [9, 16];
  const maxU = Math.max(1, Math.floor(Math.min(sw / a, sh / b)));
  const u = Math.max(1, Math.round(st.s * maxU));
  const w = a * u;
  const h = b * u;
  const x = Math.min(Math.max(0, sw - w), Math.max(0, Math.round(st.cx * sw - w / 2)));
  const y = Math.min(Math.max(0, sh - h), Math.max(0, Math.round(st.cy * sh - h / 2)));
  return { x, y, w, h };
}

// Shows the image with two draggable frames (16:9 and 9:16).
// Drag a frame to move it, use the slider to zoom it, then download both crops.
// native = true: crops keep the original pixels (no resize, no quality loss).
// name: base file name for downloads.
// register: receives (ext, img) => [{ tag, blob }], applying these frames to any image.
export default function PairCropper({ blob, native = false, name, register }) {
  const [url, setUrl] = useState("");
  const [dim, setDim] = useState([1, 1]);
  const [err, setErr] = useState("");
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

  // Keep the parent's export function in sync with the current frames
  useEffect(() => {
    register?.(async (ext, img) => {
      const out = [];
      for (const kind of ["land", "port"]) out.push(await render(kind, ext, img));
      return out;
    });
  });

  const [sw, sh] = dim;
  const minZoom = native ? 5 : 50;

  const clamp = (v, half) => Math.min(1 - half, Math.max(half, v));

  function place(kind, st) {
    const [wf, hf] = frameFrac(kind, st.s, sw, sh);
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

  // Draw one crop. ext = "png" or "jpg"
  function render(kind, ext, img = imgRef.current) {
    return new Promise((resolve, reject) => {
      if (!img || !img.naturalWidth) {
        reject(new Error("Image is still loading. Try again."));
        return;
      }
      const iw = img.naturalWidth;
      const ih = img.naturalHeight;
      const st = states[kind];
      const tag = kind === "land" ? "landscape" : "portrait";
      let sx, sy, cw, ch, ow, oh;
      if (native) {
        const r = cropRect(kind, st, iw, ih);
        sx = r.x;
        sy = r.y;
        cw = r.w;
        ch = r.h;
        ow = r.w;
        oh = r.h;
      } else {
        const [wf, hf] = frameFrac(kind, st.s, iw, ih);
        sx = (st.cx - wf / 2) * iw;
        sy = (st.cy - hf / 2) * ih;
        cw = wf * iw;
        ch = hf * ih;
        [ow, oh] = kind === "land" ? OUT_LAND : OUT_PORT;
      }
      const c = document.createElement("canvas");
      c.width = ow;
      c.height = oh;
      const ctx = c.getContext("2d");
      if (!ctx) {
        reject(new Error("This image is too big for this device."));
        return;
      }
      if (ext === "jpg") {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, ow, oh);
      }
      ctx.imageSmoothingEnabled = !native;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, sx, sy, cw, ch, 0, 0, ow, oh);
      const type = ext === "png" ? "image/png" : "image/jpeg";
      c.toBlob(
        (b) => {
          if (!b) {
            reject(new Error("Could not save the image."));
            return;
          }
          resolve({ tag, blob: b });
        },
        type,
        native ? 1 : 0.95
      );
    });
  }

  async function save(kind, ext) {
    setErr("");
    try {
      const out = await render(kind, ext);
      saveBlob(out.blob, `${name || `imagemaster-${Date.now()}`}-${out.tag}.${ext}`);
    } catch (e) {
      setErr(e.message);
    }
  }

  function saveSquare(ext) {
    if (blob) saveAs(blob, `imagemaster-${Date.now()}-square`, ext).catch(() => {});
  }

  function frame(kind, color, label, z) {
    const st = states[kind];
    const [wf, hf] = frameFrac(kind, st.s, sw, sh);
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
          border: `3px dashed ${color}`,
          background: `${color}22`,
          boxSizing: "border-box",
          cursor: "grab",
          touchAction: "none",
          zIndex: z,
        }}
      >
        <div
          style={{
            position: "absolute",
            inset: SAFE[kind],
            border: `1px solid ${color}`,
            pointerEvents: "none",
          }}
        />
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

  const landSize = native
    ? (() => {
        const r = cropRect("land", land, sw, sh);
        return `${r.w}x${r.h}`;
      })()
    : `${OUT_LAND[0]}x${OUT_LAND[1]}`;
  const portSize = native
    ? (() => {
        const r = cropRect("port", port, sw, sh);
        return `${r.w}x${r.h}`;
      })()
    : `${OUT_PORT[0]}x${OUT_PORT[1]}`;

  return (
    <>
      <label>Frame the crops: drag the frames</label>
      <div ref={box} style={{ position: "relative", width: "100%", lineHeight: 0, userSelect: "none", marginTop: 10 }}>
        {url && (
          <img
            ref={imgRef}
            src={url}
            alt="source"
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
        min={minZoom}
        max="100"
        value={Math.round(land.s * 100)}
        style={RANGE}
        onChange={(e) => onZoom("land", +e.target.value)}
      />
      <label>Portrait zoom: {Math.round(port.s * 100)}%</label>
      <input
        type="range"
        min={minZoom}
        max="100"
        value={Math.round(port.s * 100)}
        style={RANGE}
        onChange={(e) => onZoom("port", +e.target.value)}
      />

      {err && <div className="err">{err}</div>}

      <label>Download landscape ({landSize})</label>
      <div className="acc-row">
        <button type="button" onClick={() => save("land", "png")}>PNG</button>
        <button type="button" onClick={() => save("land", "jpg")}>JPG</button>
      </div>

      <label>Download portrait ({portSize})</label>
      <div className="acc-row">
        <button type="button" onClick={() => save("port", "png")}>PNG</button>
        <button type="button" onClick={() => save("port", "jpg")}>JPG</button>
      </div>

      {!native && (
        <>
          <label>Download square ({PAIR_SQ}x{PAIR_SQ})</label>
          <div className="acc-row">
            <button type="button" onClick={() => saveSquare("png")}>PNG</button>
            <button type="button" onClick={() => saveSquare("jpg")}>JPG</button>
          </div>
        </>
      )}
    </>
  );
}
