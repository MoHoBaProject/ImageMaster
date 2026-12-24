"use client";

import { useEffect, useRef, useState } from "react";
import { buildPairPrompt } from "./pairHint";
import BgRemover from "./components/BgRemover";
import PairCropper, { PAIR_SQ } from "./components/PairCropper";
import { imgSize, saveAs, shrinkImage } from "./lib/image";
import { saveHistory } from "./lib/history";

const MODELS = [
  { id: "flux-2-klein-9b", label: "FLUX.2 klein 9B (recommended)" },
  { id: "lucid-origin", label: "Lucid Origin (photoreal, text only)" },
  { id: "flux-2-klein-4b", label: "FLUX.2 klein 4B (cheaper)" },
  { id: "flux-2-dev", label: "FLUX.2 dev (best FLUX quality)" },
  { id: "flux-1-schnell", label: "FLUX.1 schnell (text only, fast)" },
];

// Models that cannot take reference images
const TEXT_ONLY = ["lucid-origin", "flux-1-schnell"];

const SIZES = [
  { id: "1920x1080", label: "16:9 Full HD (1920x1080) default" },
  { id: "2048x1152", label: "16:9 max (2048x1152)" },
  { id: "1080x1920", label: "9:16 Full HD portrait (1080x1920)" },
  { id: "auto", label: "Same as input image (max 2048)" },
  { id: "2048x928", label: "20:9 (2048x928)" },
  { id: "1280x720", label: "16:9 (1280x720)" },
  { id: "1024x1024", label: "1:1 (1024x1024)" },
  { id: "2048x2048", label: "1:1 max (2048x2048)" },
  { id: "720x1280", label: "9:16 portrait (720x1280)" },
];

// Sizes that make a square image
const SQUARE_SIZES = ["1024x1024", "2048x2048"];

const MAX_IMAGES = 3;
const MAX_GEN = 2048; // Cloudflare max width/height

const LS_ACCOUNTS = "im_accounts";
const LS_SELECTED = "im_account_sel";

const TOAST_STYLE = {
  position: "fixed",
  left: "50%",
  bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
  transform: "translateX(-50%)",
  maxWidth: "90vw",
  padding: "8px 14px",
  borderRadius: 8,
  background: "#06210f",
  border: "1px solid #22c55e",
  color: "#4ade80",
  fontSize: 13,
  zIndex: 50,
};

// Size sent to the API: same ratio, max side 2048, multiple of 16
function fitGen(w, h) {
  const s = Math.min(1, MAX_GEN / Math.max(w, h));
  const r = (v) => Math.max(256, Math.round((v * s) / 16) * 16);
  return [r(w), r(h)];
}

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState(MODELS[0].id);
  const [size, setSize] = useState(SIZES[0].id);
  const [pair, setPair] = useState(false); // square image + manual landscape/portrait crops
  const [accounts, setAccounts] = useState([]);
  const [account, setAccount] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null); // null = adding a new account
  const [form, setForm] = useState({ name: "", accountId: "", token: "" });
  const [statuses, setStatuses] = useState({}); // { [id]: { s: "checking" | "ok" | "bad", msg } }
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState("");
  const [images, setImages] = useState([]); // [{ blob, url }]
  const [results, setResults] = useState([]); // [{ url, name, label }]
  const [resultBlob, setResultBlob] = useState(null);
  const [squareBlob, setSquareBlob] = useState(null);
  const [mode, setMode] = useState(""); // "", "single" or "pair" (what the last run made)
  const [runId, setRunId] = useState(0);
  const resultUrlsRef = useRef([]);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState("");
  const toastTimer = useRef(null);

  async function saveRemote(list) {
    const res = await fetch("/api/accounts", {
      method: "PUT",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accounts: list }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || `Error ${res.status}`);
    }
  }

  async function load() {
    try {
      const res = await fetch("/api/accounts", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Error ${res.status}`);

      let list = data.accounts || [];
      // One-time migration of old browser-only accounts to Cloudflare
      if (!list.length) {
        try {
          const old = JSON.parse(localStorage.getItem(LS_ACCOUNTS) || "[]");
          if (Array.isArray(old) && old.length) {
            await saveRemote(old);
            list = old;
            setNote(`Moved ${old.length} account(s) to Cloudflare.`);
          }
        } catch {}
      }

      const sel = localStorage.getItem(LS_SELECTED);
      setAccounts(list);
      setAccount(list.some((a) => a.id === sel) ? sel : list[0]?.id || "");
    } catch (e) {
      setNote(`Load failed: ${e.message}`);
    }
  }

  useEffect(() => {
    load();
  }, []);

  // Wipe everything cached (service workers, Cache Storage, session data,
  // local data) except the accounts, then reload the page
  async function hardRefresh() {
    setRefreshing(true);
    try {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
      if (window.caches) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      const keep = {};
      [LS_ACCOUNTS, LS_SELECTED].forEach((k) => {
        const v = localStorage.getItem(k);
        if (v !== null) keep[k] = v;
      });
      localStorage.clear();
      sessionStorage.clear();
      Object.entries(keep).forEach(([k, v]) => localStorage.setItem(k, v));
    } catch {}
    window.location.reload();
  }

  function persist(list) {
    setAccounts(list);
    saveRemote(list).catch((e) => setNote(`Save failed: ${e.message}`));
  }

  function selectAccount(id) {
    setAccount(id);
    try {
      localStorage.setItem(LS_SELECTED, id);
    } catch {}
  }

  function showToast(text) {
    clearTimeout(toastTimer.current);
    setToast(text);
    toastTimer.current = setTimeout(() => setToast(""), 3500);
  }

  function openForm(acc) {
    setEditingId(acc ? acc.id : null);
    setForm(
      acc
        ? { name: acc.name, accountId: acc.accountId, token: acc.token }
        : { name: "", accountId: "", token: "" }
    );
    setFormOpen(true);
  }

  function saveAccount() {
    const accountId = form.accountId.trim();
    const token = form.token.trim();
    if (!accountId || !token) return;
    if (editingId) {
      persist(
        accounts.map((a) =>
          a.id === editingId ? { ...a, name: form.name.trim() || a.name, accountId, token } : a
        )
      );
      setStatuses((prev) => {
        const next = { ...prev };
        delete next[editingId];
        return next;
      });
    } else {
      const id = String(Date.now());
      const name = form.name.trim() || `Account ${accounts.length + 1}`;
      persist([...accounts, { id, name, accountId, token }]);
      selectAccount(id);
    }
    setFormOpen(false);
    setEditingId(null);
  }

  function deleteAccount() {
    if (!editingId) return;
    if (!window.confirm("Delete this account?")) return;
    const list = accounts.filter((a) => a.id !== editingId);
    persist(list);
    if (account === editingId) selectAccount(list[0]?.id || "");
    setStatuses((prev) => {
      const next = { ...prev };
      delete next[editingId];
      return next;
    });
    setFormOpen(false);
    setEditingId(null);
  }

  async function checkOne(acc) {
    setStatuses((prev) => ({ ...prev, [acc.id]: { s: "checking" } }));
    let result;
    try {
      const res = await fetch("/api/check", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accountId: acc.accountId, token: acc.token }),
      });
      const data = await res.json().catch(() => ({}));
      result = data.ok
        ? { s: "ok", msg: "Neurons available" }
        : { s: "bad", msg: data.error || `Error ${res.status}` };
    } catch (e) {
      result = { s: "bad", msg: e.message };
    }
    setStatuses((prev) => ({ ...prev, [acc.id]: result }));
  }

  async function checkAll() {
    if (!accounts.length) return;
    setChecking(true);
    await Promise.all(accounts.map(checkOne));
    setChecking(false);
  }

  // Copy picked files into memory right away: on Android the picked file
  // can become unreadable later (e.g. after switching apps)
  async function onFile(e) {
    const picked = Array.from(e.target.files || []);
    e.target.value = "";
    if (!picked.length) return;
    const room = MAX_IMAGES - images.length;
    if (room <= 0) {
      setError(`Max ${MAX_IMAGES} images.`);
      return;
    }
    try {
      const added = [];
      for (const f of picked.slice(0, room)) {
        const copy = new Blob([await f.arrayBuffer()], { type: f.type || "image/jpeg" });
        added.push({ blob: copy, url: URL.createObjectURL(copy) });
      }
      setImages((prev) => [...prev, ...added].slice(0, MAX_IMAGES));
      setError(picked.length > room ? `Max ${MAX_IMAGES} images.` : "");
    } catch {
      setError("Could not read image. Pick it again.");
    }
  }

  function removeImage(i) {
    setImages((prev) => {
      const gone = prev[i];
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((_, idx) => idx !== i);
    });
  }

  // One generation call. Returns the image as a Blob.
  async function callGen(acc, { prompt: p, model: m, width, height, seed, blobs }) {
    const fd = new FormData();
    fd.append("prompt", p);
    fd.append("model", m);
    fd.append("width", String(width));
    fd.append("height", String(height));
    fd.append("accountId", acc.accountId);
    fd.append("token", acc.token);
    fd.append("seed", String(seed));
    // Shrink references: any upload size works, avoids error 413
    for (let i = 0; i < blobs.length; i++) {
      fd.append(`image_${i}`, await shrinkImage(blobs[i]), `input_${i}.jpg`);
    }
    const res = await fetch("/api/generate", { method: "POST", body: fd, cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Error ${res.status}`);
      err.noNeurons = data.noNeurons;
      throw err;
    }
    // Turn the base64 data URL into a Blob: large data: links often fail
    // to download on Android (leaves .pending-* files)
    return await (await fetch(data.image)).blob();
  }

  // Try every account once, starting with the selected one and wrapping around.
  // Only a "no neurons" error moves to the next account.
  async function genWithRotation(start, opts) {
    for (let n = 0; n < accounts.length; n++) {
      const acc = accounts[(start + n) % accounts.length];
      if (n > 0) {
        selectAccount(acc.id);
        showToast(`Account "${acc.name}" activated`);
      }
      try {
        return { blob: await callGen(acc, opts), acc };
      } catch (e) {
        if (!e.noNeurons) throw e;
        setStatuses((prev) => ({
          ...prev,
          [acc.id]: { s: "bad", msg: "No neurons left today (resets 00:00 UTC)." },
        }));
      }
    }
    throw new Error("No account has neurons left today (resets 00:00 UTC).");
  }

  function addResult(blob, label) {
    const url = URL.createObjectURL(blob);
    resultUrlsRef.current.push(url);
    const ext = blob.type === "image/png" ? "png" : "jpg";
    const name = `imagemaster-${Date.now()}-${label}.${ext}`;
    setResults((prev) => [...prev, { url, name, label }]);
  }

  // Runs in the background so the result shows without waiting
  function keep(meta, output, refs) {
    setSaved("Saving to history...");
    saveHistory(meta, output, refs)
      .then(() => setSaved("Saved to history ✓"))
      .catch((e) => setSaved(`History not saved: ${e.message}`));
  }

  async function onSubmit() {
    setError("");
    setSaved("");
    setResults([]);
    setResultBlob(null);
    setSquareBlob(null);
    setMode("");
    resultUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    resultUrlsRef.current = [];

    if (!prompt.trim()) {
      setError("Write a prompt first.");
      return;
    }

    const start = accounts.findIndex((a) => a.id === account);
    if (start < 0) {
      setError("Add an account first.");
      return;
    }

    setLoading(true);
    try {
      const refBlobs = images.map((im) => im.blob);
      // Text-only models cannot use reference images: switch to FLUX.2 dev
      const genModel = refBlobs.length && TEXT_ONLY.includes(model) ? "flux-2-dev" : model;

      // New random seed every time so the result is never the same image again
      const seed = Math.floor(Math.random() * 2147483647);
      const meta = { prompt, model: genModel, pair, seed };

      if (pair) {
        // One square image; the crops are framed by hand afterwards
        const { blob: sq, acc } = await genWithRotation(start, {
          prompt: buildPairPrompt(prompt),
          model: genModel,
          width: PAIR_SQ,
          height: PAIR_SQ,
          seed,
          blobs: refBlobs,
        });
        keep(
          {
            ...meta,
            account: acc.name,
            sentPrompt: buildPairPrompt(prompt),
            size: "pair",
            width: PAIR_SQ,
            height: PAIR_SQ,
          },
          sq,
          refBlobs
        );
        setSquareBlob(sq);
        setRunId((n) => n + 1);
        setMode("pair");
      } else {
        let width, height;
        if (size === "auto") {
          [width, height] = refBlobs.length ? await imgSize(refBlobs[0]) : [1920, 1080];
        } else {
          [width, height] = size.split("x").map(Number);
        }
        const [gw, gh] = fitGen(width, height);
        const { blob, acc } = await genWithRotation(start, {
          prompt,
          model: genModel,
          width: gw,
          height: gh,
          seed,
          blobs: refBlobs,
        });
        keep({ ...meta, account: acc.name, size, width: gw, height: gh }, blob, refBlobs);
        setResultBlob(blob);
        addResult(blob, "image");
        setMode("single");
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap">
      <h1>ImageMaster</h1>
      <p className="sub">Prompt only, image only, or both. Powered by Cloudflare Workers AI.</p>

      <label>Prompt</label>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="Top-down city map with roundabout, river, highway..."
      />

      <label>Reference images (optional, up to {MAX_IMAGES})</label>
      <input
        type="file"
        accept="image/*"
        multiple
        onChange={onFile}
        disabled={images.length >= MAX_IMAGES}
      />
      {images.length > 0 && (
        <div className="thumbs">
          {images.map((im, i) => (
            <div key={im.url} className="thumb">
              <img src={im.url} alt={`ref ${i}`} />
              <button type="button" className="x" onClick={() => removeImage(i)}>
                ×
              </button>
            </div>
          ))}
        </div>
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
          <select value={size} onChange={(e) => setSize(e.target.value)} disabled={pair}>
            {SIZES.map((s) => (
              <option key={s.id} value={s.id}>{s.label}</option>
            ))}
          </select>
        </div>
      </div>

      <label>
        <input
          type="checkbox"
          checked={pair}
          onChange={(e) => setPair(e.target.checked)}
        />{" "}
        Landscape + portrait pair (square image, you frame both crops)
      </label>

      <label>Account</label>
      <select value={account} onChange={(e) => selectAccount(e.target.value)}>
        {accounts.length === 0 && <option value="">No accounts yet</option>}
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>{a.name}</option>
        ))}
      </select>

      <div className="acc-row">
        <button className="sec" type="button" onClick={() => openForm()} disabled={checking}>
          Add
        </button>
        <button
          className="sec"
          type="button"
          onClick={checkAll}
          disabled={!accounts.length || checking}
        >
          {checking ? "Checking..." : "Check all"}
        </button>
      </div>

      {note && <div className="acc-msg">{note}</div>}

      {accounts.length > 0 && (
        <>
          <button
            className="sec acc-toggle"
            type="button"
            onClick={() => setListOpen((v) => !v)}
          >
            Accounts ({accounts.length}) {listOpen ? "▴" : "▾"}
          </button>
          {listOpen && (
            <div className="acc-list">
              {accounts.map((a) => {
                const st = statuses[a.id] || {};
                const busy = st.s === "checking";
                return (
                  <div key={a.id} className="acc-item">
                    <span className={`dot ${st.s || "idle"}`} />
                    <div className="acc-info">
                      <div>{a.name}</div>
                      {st.msg && <div className="acc-msg">{st.msg}</div>}
                    </div>
                    <button
                      className="sec"
                      type="button"
                      onClick={() => checkOne(a)}
                      disabled={busy || checking}
                    >
                      {busy ? "..." : "Check"}
                    </button>
                    <button className="sec" type="button" onClick={() => openForm(a)} disabled={checking}>
                      Edit
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {formOpen && (
        <div className="acc-form">
          <input
            type="text"
            placeholder="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <input
            type="text"
            placeholder="Account ID"
            value={form.accountId}
            onChange={(e) => setForm({ ...form, accountId: e.target.value })}
          />
          <input
            type="password"
            placeholder="API Token"
            value={form.token}
            onChange={(e) => setForm({ ...form, token: e.target.value })}
          />
          <div className="btns">
            <button
              type="button"
              onClick={saveAccount}
              disabled={!form.accountId.trim() || !form.token.trim()}
            >
              {editingId ? "Update" : "Save"}
            </button>
            {editingId && (
              <button className="sec" type="button" onClick={deleteAccount}>
                Delete
              </button>
            )}
            <button className="sec" type="button" onClick={() => setFormOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <button onClick={onSubmit} disabled={loading || refreshing} type="button">
        {loading ? "Generating..." : "Generate"}
      </button>
      <button className="sec" onClick={hardRefresh} disabled={loading || refreshing} type="button">
        {refreshing ? "Refreshing..." : "Refresh (clear cache)"}
      </button>

      {error && <div className="err">{error}</div>}
      {saved && <div className="acc-msg">{saved}</div>}
      {toast && (
        <div role="status" style={TOAST_STYLE}>
          {toast}
        </div>
      )}

      {mode === "pair" && squareBlob && <PairCropper key={runId} blob={squareBlob} />}

      {mode === "single" && results.length > 0 && (
        <>
          {results.map((r) => {
            const base = r.name.replace(/\.\w+$/, "");
            return (
              <div key={r.url}>
                <img className="result" src={r.url} alt={r.label} />
                <div className="acc-row">
                  <button
                    type="button"
                    onClick={() => saveAs(resultBlob, base, "png").catch((e) => setError(e.message))}
                  >
                    Download PNG
                  </button>
                  <button
                    type="button"
                    onClick={() => saveAs(resultBlob, base, "jpg").catch((e) => setError(e.message))}
                  >
                    Download JPG
                  </button>
                  {SQUARE_SIZES.includes(size) && (
                    <button
                      className="sec"
                      type="button"
                      onClick={() =>
                        saveAs(resultBlob, `${base}-square`, "png").catch((e) => setError(e.message))
                      }
                    >
                      Square PNG
                    </button>
                  )}
                  {SQUARE_SIZES.includes(size) && (
                    <button
                      className="sec"
                      type="button"
                      onClick={() =>
                        saveAs(resultBlob, `${base}-square`, "jpg").catch((e) => setError(e.message))
                      }
                    >
                      Square JPG
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          <BgRemover blob={resultBlob} />
        </>
      )}
    </main>
  );
}
