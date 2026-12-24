"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";

export default function HistoryItem() {
  const { id } = useParams();
  const router = useRouter();
  const [item, setItem] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  useEffect(() => {
    fetch(`/api/history/${id}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
        setItem(data);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  async function copy(key, text) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1500);
    } catch {
      setError("Copy failed.");
    }
  }

  async function remove() {
    if (!window.confirm("Delete this item?")) return;
    const res = await fetch(`/api/history/${id}`, { method: "DELETE" });
    if (res.ok) router.push("/history");
    else setError(`Error ${res.status}`);
  }

  const picture = (file) => (
    <div key={file}>
      <img className="result" src={`/api/history/${id}/${file}`} alt={file} />
      <a className="dl" href={`/api/history/${id}/${file}?dl=1`} download>
        Download
      </a>
    </div>
  );

  const prompt = (key, title, text) => (
    <>
      <label>{title}</label>
      <div className="box">{text}</div>
      <button className="sec" type="button" onClick={() => copy(key, text)}>
        {copied === key ? "Copied ✓" : "Copy"}
      </button>
    </>
  );

  return (
    <main className="wrap">
      {error && <div className="err">{error}</div>}
      {!item && !error && <p className="sub">Loading...</p>}
      {item && (
        <>
          <p className="sub">{new Date(item.time).toLocaleString()}</p>

          <label>Images you sent</label>
          {item.refs.length ? item.refs.map(picture) : <div className="box">None</div>}

          {prompt("prompt", "Your prompt", item.prompt)}
          {item.sentPrompt && prompt("sent", "Full prompt sent to the model", item.sentPrompt)}

          <label>Settings</label>
          <div className="box">
            {[
              `Model: ${item.model}`,
              `Size: ${item.size} (${item.width}x${item.height})`,
              `Pair mode: ${item.pair ? "on" : "off"}`,
              `Seed: ${item.seed}`,
              `Account: ${item.account}`,
            ].join("\n")}
          </div>

          <label>Output</label>
          {picture("output")}

          <button className="sec" type="button" onClick={remove}>
            Delete
          </button>

          <label>Page link</label>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <a
              href={window.location.href}
              style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", color: "inherit" }}
            >
              {window.location.href}
            </a>
            <button
              className="sec"
              type="button"
              style={{ width: "auto", margin: 0 }}
              onClick={() => copy("link", window.location.href)}
            >
              {copied === "link" ? "Copied ✓" : "Copy"}
            </button>
          </div>
        </>
      )}
    </main>
  );
}
