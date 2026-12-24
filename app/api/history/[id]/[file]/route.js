import { getCloudflareContext } from "@opennextjs/cloudflare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EXT = { "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

export async function GET(req, { params }) {
  const { id, file } = await params;
  const { env } = getCloudflareContext();
  const { value, metadata } = await env.ACCOUNTS_KV.getWithMetadata(`hf:${id}:${file}`, "arrayBuffer");
  if (!value) return new Response("Not found", { status: 404 });

  const type = metadata?.type?.startsWith("image/") ? metadata.type : "image/jpeg";
  const headers = {
    "Content-Type": type,
    "Cache-Control": "private, max-age=86400",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
  };
  if (new URL(req.url).searchParams.has("dl")) {
    const name = `imagemaster-${id}-${file}.${EXT[type] || "jpg"}`;
    headers["Content-Disposition"] = `attachment; filename="${name}"`;
  }
  return new Response(value, { headers });
}
