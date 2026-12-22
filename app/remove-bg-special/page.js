"use client";

import { useEffect, useRef, useState } from "react";
import ImagePicker from "../components/ImagePicker";
import { saveBlob } from "../lib/image";

const LIB = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2";
const MODEL = "Xenova/slimsam-77-uniform";
let enginePromise;

// Load the library and model once
function loadEngine() {
  if (!enginePromise) {
    enginePromise = (async () => {
      const t = await import(/* webpackIgnore: true */ LIB);
      t.env.allowLocalModels = false;
      t.env.remoteHost = `${window.location.origin}/api/hf/`;
      const [model, processor] = await Promise.all([
        t.SamModel.from_pretrained(MODEL, { dtype: "q8" }),
        t.AutoProcessor.from_pretrained(MODEL),
      ]);
      return { t, model, processor };
    })().catch((e) => {
      enginePromise = null;
      throw e;
    });
  }
  return enginePromise;
}

export default function RemoveBgSpecialPage() {
  const view = useRef(null);
  const data = useRef(null); // { img, inputs, embeddings }
  const cut = useRef(null); // full size cutout canvas
  const box = useRef(null); // cutout bounds
  const job = useRef(0);
  const [points, setPoints] = useState([]); // [{ x, y, add }]
  const [add, setAdd] = useState(true);
  const [level, setLevel] = useState(-1); // -1 = best score
  const [status, setStatus] = useState("");
  const [ready, setReady] = useState(false);
  const [has, setHas] = useState(false);

  async function onPick(blob) {
    const id = ++job.current;
    data.current = null;
    cut.current = null;
    setPoints([]);
    setReady(false);
    setHas(false);
    try {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.src = url;
      await img.decode();
      draw(img);
      setStatus("Loading model (first time only)...");
      const { t, model, processor } = await loadEngine();
      setStatus("Analyzing image...");
      const inputs = await processor(await t.RawImage.read(url));
      const embeddings = await model.get_image_embeddings(inputs);
      URL.revokeObjectURL(url);
      if (id !== job.current) return;
      data.current = { img, inputs, embeddings };
      setReady(true);
      setStatus("Tap an object.");
    } catch (e) {
      if (id === job.current) setStatus(`Error: ${e.message}`);
    }
  }

  function draw(img, list = []) {
    const c = view.current;
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0);
    if (cut.current) {
      ctx.fillStyle = "rgba(0,0,0,0.7)";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(cut.current, 0, 0);
    }
    for (const p of list) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, c.width / 130, 0, Math.PI * 2);
      ctx.fillStyle = p.add ? "#00e676" : "#ff1744";
      ctx.fill();
    }
  }

  // Run the decoder whenever points or mask size change
  useEffect(() => {
    const d = data.current;
    if (!d) return;
    let dead = false;
    if (!points.length) {
      cut.current = null;
      setHas(false);
      draw(d.img);
      return;
    }
    (async () => {
      try {
        const { t, model, processor } = await loadEngine();
        const [rh, rw] = d.inputs.reshaped_input_sizes[0];
        const w = d.img.naturalWidth;
        const h = d.img.naturalHeight;
        const n = points.length;
        const coords = points.flatMap((p) => [(p.x / w) * rw, (p.y / h) * rh]);
        const out = await model({
          ...d.embeddings,
          input_points: new t.Tensor("float32", coords, [1, 1, n, 2]),
          input_labels: new t.Tensor("int64", points.map((p) => BigInt(p.add ? 1 : 0)), [1, 1, n]),
        });
        const masks = await processor.post_process_masks(
          out.pred_masks,
          d.inputs.original_sizes,
          d.inputs.reshaped_input_sizes
        );
        if (dead) return;
        const scores = Array.from(out.iou_scores.data);
        const best = level >= 0 ? level : scores.indexOf(Math.max(...scores));
        makeCut(d.img, masks[0].data, best * w * h);
        draw(d.img, points);
        setHas(true);
      } catch (e) {
        if (!dead) setStatus(`Error: ${e.message}`);
      }
    })();
    return () => {
      dead = true;
    };
  }, [points, level]);

  function makeCut(img, mask, offset) {
    const c = document.createElement("canvas");
    const w = (c.width = img.naturalWidth);
    const h = (c.height = img.naturalHeight);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, w, h);
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let i = 0; i < w * h; i++) {
      if (!mask[offset + i]) {
        px.data[i * 4 + 3] = 0;
        continue;
      }
      const x = i % w;
      const y = (i / w) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    ctx.putImageData(px, 0, 0);
    cut.current = c;
    box.current = x1 >= x0 ? [x0, y0, x1 - x0 + 1, y1 - y0 + 1] : null;
  }

  function onTap(e) {
    if (!ready) return;
    const c = view.current;
    const r = c.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * c.width;
    const y = ((e.clientY - r.top) / r.height) * c.height;
    setPoints((p) => [...p, { x, y, add }]);
  }

  function download(crop) {
    if (!cut.current || !box.current) return;
    let out = cut.current;
    if (crop) {
      const [x, y, w, h] = box.current;
      out = document.createElement("canvas");
      out.width = w;
      out.height = h;
      out.getContext("2d").drawImage(cut.current, x, y, w, h, 0, 0, w, h);
    }
    out.toBlob((b) => b && saveBlob(b, `imagemaster-object-${Date.now()}.png`), "image/png");
  }

  return (
    <main className="wrap">
      <h1>Remove BG Special</h1>
      <p className="sub">Tap an object to cut it out. Tap more parts to add them.</p>
      <ImagePicker onPick={onPick} />
      {status && <div className="acc-msg">{status}</div>}
      <canvas
        ref={view}
        onClick={onTap}
        style={{ display: "block", width: "100%", height: "auto", marginTop: 10, borderRadius: 8 }}
      />
      {ready && (
        <>
          <label>Tap mode</label>
          <select value={add ? "add" : "remove"} onChange={(e) => setAdd(e.target.value === "add")}>
            <option value="add">Add part (green)</option>
            <option value="remove">Remove part (red)</option>
          </select>
          <label>Selection size</label>
          <select value={level} onChange={(e) => setLevel(+e.target.value)}>
            <option value={-1}>Auto</option>
            <option value={0}>Option 1</option>
            <option value={1}>Option 2</option>
            <option value={2}>Option 3</option>
          </select>
          <div className="acc-row">
            <button className="sec" type="button" onClick={() => setPoints((p) => p.slice(0, -1))}>
              Undo
            </button>
            <button className="sec" type="button" onClick={() => setPoints([])}>
              Clear
            </button>
          </div>
          <button type="button" disabled={!has} onClick={() => download(false)}>
            Download PNG (same size)
          </button>
          <button type="button" disabled={!has} onClick={() => download(true)}>
            Download PNG (cropped)
          </button>
        </>
      )}
    </main>
  );
}
