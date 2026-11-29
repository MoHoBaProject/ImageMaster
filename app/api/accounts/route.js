import { getCloudflareContext } from "@opennextjs/cloudflare";

export const runtime = "nodejs";

const KV_KEY = "accounts";

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  const { env } = getCloudflareContext();
  const list = (await env.ACCOUNTS_KV.get(KV_KEY, "json")) || [];
  return json({ accounts: list });
}

export async function PUT(req) {
  const { env } = getCloudflareContext();

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  if (!Array.isArray(body?.accounts)) return json({ error: "Invalid accounts." }, 400);

  const list = body.accounts
    .map((x) => ({
      id: String(x?.id || ""),
      name: String(x?.name || "").slice(0, 80),
      accountId: String(x?.accountId || "").trim(),
      token: String(x?.token || "").trim(),
    }))
    .filter((x) => x.id && x.accountId && x.token);

  await env.ACCOUNTS_KV.put(KV_KEY, JSON.stringify(list));
  return json({ ok: true });
}
