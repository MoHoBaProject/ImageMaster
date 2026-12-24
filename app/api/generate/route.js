export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED_MODELS = [
  "lucid-origin",
  "flux-2-klein-9b",
  "flux-2-klein-4b",
  "flux-2-dev",
  "flux-1-schnell",
];

// Models that cannot take input images
const TEXT_ONLY = ["lucid-origin", "flux-1-schnell"];

const PROVIDER = {
  "lucid-origin": "leonardo",
};

const NO_STORE = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
};

function json(body, status = 200) {
  return Response.json(body, { status, headers: NO_STORE });
}

export async function POST(req) {
  let form;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Invalid form data." }, 400);
  }

  const accountId = (form.get("accountId") || "").toString().trim();
  const token = (form.get("token") || "").toString().trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(accountId) || !token) {
    return json({ error: "Missing or invalid account ID / API token." }, 400);
  }

  const prompt = (form.get("prompt") || "").toString().trim();
  const model = (form.get("model") || "lucid-origin").toString();
  const width = parseInt(form.get("width") || "1920", 10);
  const height = parseInt(form.get("height") || "1088", 10);

  // Fresh random seed on every request so identical inputs never return the same image
  let seed = parseInt(form.get("seed") || "", 10);
  if (!Number.isFinite(seed)) seed = Math.floor(Math.random() * 2147483647);

  // Up to 4 reference images: image_0 .. image_3
  const images = [];
  for (let i = 0; i < 4; i++) {
    const f = form.get(`image_${i}`);
    if (f && typeof f !== "string" && f.size > 0) images.push(f);
  }
  const hasImage = images.length > 0;

  if (!prompt) return json({ error: "Prompt is required." }, 400);
  if (!ALLOWED_MODELS.includes(model)) {
    return json({ error: "Unknown model." }, 400);
  }
  if (TEXT_ONLY.includes(model) && hasImage) {
    return json({ error: "This model does not support input images. Pick a FLUX.2 model." }, 400);
  }

  const provider = PROVIDER[model] || "black-forest-labs";
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/${provider}/${model}`;

  let res;
  try {
    if (model === "flux-1-schnell") {
      res = await fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ prompt, steps: 8, seed }),
      });
    } else if (model === "lucid-origin") {
      res = await fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt,
          width: Math.min(2500, width),
          height: Math.min(2500, height),
          num_steps: 40,
          guidance: 4.5,
          seed,
        }),
      });
    } else {
      const fd = new FormData();
      fd.append("prompt", prompt);
      fd.append("width", String(width));
      fd.append("height", String(height));
      fd.append("seed", String(seed));
      images.forEach((img, i) => fd.append(`input_image_${i}`, img, `input_${i}.jpg`));
      res = await fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
    }
  } catch (e) {
    return json({ error: `Request failed: ${e.message}` }, 502);
  }

  const contentType = res.headers.get("content-type") || "";

  // Some models may return raw image bytes
  if (res.ok && contentType.startsWith("image/")) {
    const buf = Buffer.from(await res.arrayBuffer());
    return json({ image: `data:${contentType};base64,${buf.toString("base64")}` });
  }

  const data = await res.json().catch(() => null);

  if (!res.ok || !data || data.success === false) {
    const msg =
      data?.errors?.map((e) => e.message).join("\n") ||
      `Cloudflare error (${res.status})`;
    // Daily free neurons used up: the client switches to the next account
    const noNeurons = (data?.errors || []).some(
      (e) => e.code === 4006 || e.code === 3036 || /daily free allocation/i.test(e.message || "")
    );
    return json({ error: msg, noNeurons }, res.status || 500);
  }

  const b64 = data.result?.image;
  if (!b64) return json({ error: "No image returned." }, 502);

  const mime = b64.startsWith("iVBOR") ? "image/png" : "image/jpeg";
  return json({ image: `data:${mime};base64,${b64}` });
}
