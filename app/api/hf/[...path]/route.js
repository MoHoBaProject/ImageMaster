// Proxy for the segmentation model, so the browser never calls Hugging Face directly
const ALLOWED = "Xenova/slimsam-77-uniform/resolve/";

export async function GET(_req, { params }) {
  const path = (await params).path.join("/");
  if (!path.startsWith(ALLOWED) || path.includes("..")) {
    return new Response("Not found", { status: 404 });
  }
  const res = await fetch(`https://huggingface.co/${path}`);
  if (!res.ok) return new Response("Model download failed", { status: res.status });
  return new Response(res.body, {
    headers: {
      "Content-Type": res.headers.get("content-type") || "application/octet-stream",
      "Cache-Control": "public, max-age=31536000",
    },
  });
}
