"use client";

import { useState } from "react";

const MODELS = [
  { id: "flux-2-klein-9b", label: "FLUX.2 klein 9B (recommended)" },
  { id: "flux-2-klein-4b", label: "FLUX.2 klein 4B (cheaper)" },
  { id: "flux-2-dev", label: "FLUX.2 dev (best quality)" },
  { id: "flux-1-schnell", label: "FLUX.1 schnell (text only, fast)" },
];

const SIZES = [
  { id: "1024x1024", label: "Square 1024x1024" },
  { id: "1344x768", label: "Landscape 1344x768" },
  { id: "768x1344", label: "Portrait 768x1344" },
];

// Shrink the uploaded image to max 1024px so the request stays small
function resizeImage(file, max = 1024) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          URL.revokeObjectURL(url);
          blob ? resolve(blob) : reject(new Error("Image resize failed"));
        },
        "image/jpeg",
        0.9
      );
    };
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = url;
  });
}

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(MODELS[0].id);
  const [size, setSize] = useState(SIZES[0].id);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [result, setResult] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  function onFile(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setFile(f);
    setPreview(URL.createObjectURL(f));
  }

  function clearFile() {
    setFile(null);
    setPreview("");
  }

  async function onSubmit() {
    setError("");
    setResult("");

    if (!prompt.trim()) {
      setError("Write a prompt first.");
      return;
    }

    setLoading(true);
    try {
      const [width, height] = size.split("x");
      const fd = new FormData();
      fd.append("prompt", prompt);
      fd.append("model", model);
      fd.append("width", width);
      fd.append("height", height);
      if (file) fd.append("image", await resizeImage(file), "input.jpg");

      const res = await fetch("/api/generate", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
      setResult(data.image);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <h1>CF Image Studio</h1>
      <p className="sub">Prompt only, image only, or both. Powered by Cloudflare Workers AI.</p>

      <label>Prompt</label>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="Top-down city map with roundabout, river, highway..."
      />

      <label>Reference image (optional, for editing)</label>
      <input type="file" accept="image/*" onChange={onFile} />
      {preview && (
        <>
          <img className="preview" src={preview} alt="input" />
          <button className="clear" onClick={clearFile} type="button">
            Remove image
          </button>
        </>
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
          <select value={size} onChange={(e) => setSize(e.target.value)}>
            {SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      <button onClick={onSubmit} disabled={loading} type="button">
        {loading ? "Generating..." : "Generate"}
      </button>

      {error && <div className="err">{error}</div>}

      {result && (
        <>
          <img className="result" src={result} alt="result" />
          <a className="dl" href={result} download="result.png">Download image</a>
        </>
      )}
    </main>
  );
}
