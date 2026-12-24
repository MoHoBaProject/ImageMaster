import { shrinkImage } from "./image";

export async function saveHistory(meta, output, refs) {
  const fd = new FormData();
  fd.append("meta", JSON.stringify(meta));
  fd.append("output", output, "output");
  fd.append("thumb", await shrinkImage(output, 400), "thumb.jpg");
  refs.forEach((blob, i) => fd.append(`ref${i}`, blob, `ref${i}`));
  const res = await fetch("/api/history", { method: "POST", body: fd });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || `Error ${res.status}`);
  }
}
