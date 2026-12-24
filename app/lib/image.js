// Shared image helpers. Original bytes and pixels are kept (no quality loss).

export const RANGE = { width: "100%", display: "block" };

// Real pixel size of an image blob
export function imgSize(blob) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve([img.naturalWidth, img.naturalHeight]);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read image"));
    };
    img.src = url;
  });
}

// Copy a picked file into memory with its original bytes.
// On Android the picked file can become unreadable later.
export async function readFileBlob(file) {
  return new Blob([await file.arrayBuffer()], { type: file.type || "image/jpeg" });
}

export function saveBlob(blob, name) {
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
export async function saveAs(blob, base, ext, quality = 0.95) {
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
    out = await new Promise((resolve) => c.toBlob(resolve, type, quality));
  }
  if (out) saveBlob(out, `${base}.${ext}`);
}

// JPEG copy with both sides under 512px (Workers AI FLUX.2 input limit)
export async function shrinkImage(blob, max = 511) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Could not read image"));
      img.src = url;
    });
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.floor(img.naturalWidth * s));
    c.height = Math.max(1, Math.floor(img.naturalHeight * s));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const out = await new Promise((resolve) => c.toBlob(resolve, "image/jpeg", 0.92));
    if (!out) throw new Error("Could not shrink image");
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}
