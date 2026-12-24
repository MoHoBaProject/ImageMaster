import { getCloudflareContext } from "@opennextjs/cloudflare";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(_req, { params }) {
  const { id } = await params;
  const { env } = getCloudflareContext();
  const record = await env.ACCOUNTS_KV.get(`h:${id}`, "json");
  return record ? json(record) : json({ error: "Not found." }, 404);
}

export async function DELETE(_req, { params }) {
  const { id } = await params;
  const { env } = getCloudflareContext();
  await env.ACCOUNTS_KV.delete(`h:${id}`);
  await Promise.all(
    ["output", "thumb", "ref0", "ref1", "ref2"].map((n) => env.ACCOUNTS_KV.delete(`hf:${id}:${n}`))
  );
  return json({ ok: true });
}
