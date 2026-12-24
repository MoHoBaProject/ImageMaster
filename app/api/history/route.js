import { getCloudflareContext } from "@opennextjs/cloudflare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE = 25 * 1024 * 1024; // KV value limit

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Newest first: KV lists keys in ascending order
export async function GET(req) {
  const { env } = getCloudflareContext();
  const cursor = new URL(req.url).searchParams.get("cursor") || undefined;
  const page = await env.ACCOUNTS_KV.list({ prefix: "h:", limit: 40, cursor });
  return json({
    ids: page.keys.map((k) => k.name.slice(2)),
    cursor: page.list_complete ? null : page.cursor,
  });
}

export async function POST(req) {
  const { env } = getCloudflareContext();

  let form, meta;
  try {
    form = await req.formData();
    meta = JSON.parse(form.get("meta"));
  } catch {
    return json({ error: "Invalid request." }, 400);
  }

  const files = ["output", "thumb", "ref0", "ref1", "ref2"]
    .map((name) => [name, form.get(name)])
    .filter(([, f]) => f && typeof f !== "string" && f.size > 0);
  if (!files.some(([name]) => name === "output")) return json({ error: "No output image." }, 400);
  if (files.some(([, f]) => f.size > MAX_FILE)) return json({ error: "Image over 25MB." }, 413);

  const now = Date.now();
  const id = `${1e13 - now}-${crypto.randomUUID().slice(0, 8)}`;

  try {
    for (const [name, f] of files) {
      await env.ACCOUNTS_KV.put(`hf:${id}:${name}`, await f.arrayBuffer(), {
        metadata: { type: f.type || "image/jpeg" },
      });
    }
    // Written last, so a listed item always has its files
    const record = {
      ...meta,
      id,
      time: now,
      refs: files.map(([name]) => name).filter((name) => name.startsWith("ref")),
    };
    await env.ACCOUNTS_KV.put(`h:${id}`, JSON.stringify(record));
  } catch (e) {
    return json({ error: e.message }, 500);
  }

  return json({ id });
}
