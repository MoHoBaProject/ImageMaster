export const runtime = "nodejs";
export const maxDuration = 30;

function json(body, status = 200) {
  return Response.json(body, { status });
}

// Sends one tiny flux-1-schnell request (a few dozen neurons) and reads the result:
// success = account still has neurons, quota error = daily free neurons are used up.
export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }

  const accountId = String(body?.accountId || "").trim();
  const token = String(body?.token || "").trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(accountId) || !token) {
    return json({ ok: false, error: "Invalid account ID or API token." });
  }

  let res;
  try {
    res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        // Very short prompts can trigger false NSFW errors
        body: JSON.stringify({ prompt: "a red apple on a wooden table", steps: 1 }),
      }
    );
  } catch (e) {
    return json({ ok: false, error: `Request failed: ${e.message}` });
  }

  if (res.ok) {
    res.body?.cancel();
    return json({ ok: true });
  }

  const data = await res.json().catch(() => null);
  const errs = data?.errors || [];
  const noNeurons = errs.some(
    (e) => e.code === 4006 || e.code === 3036 || /daily free allocation/i.test(e.message || "")
  );

  // The content filter answered, so the request passed the account and quota checks
  if (!noNeurons && errs.some((e) => /nsfw/i.test(e.message || ""))) {
    return json({ ok: true });
  }

  const error = noNeurons
    ? "No neurons left today (resets 00:00 UTC)."
    : errs.map((e) => e.message).join(" ") || `Cloudflare error (${res.status})`;

  return json({ ok: false, error });
}
