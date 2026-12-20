"use client";

import { useState } from "react";
import { readFileBlob, imgSize } from "../lib/image";

// Pick ONE image and keep its original bytes in memory (no re-encoding)
export default function ImagePicker({ onPick }) {
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  async function onFile(e) {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const blob = await readFileBlob(f);
      const [w, h] = await imgSize(blob);
      setError("");
      setInfo(`${f.name} - ${w}x${h}`);
      onPick(blob, f.name);
    } catch {
      setInfo("");
      setError("Could not read image. Pick it again.");
    }
  }

  return (
    <>
      <label>Upload image (original quality is kept)</label>
      <input type="file" accept="image/*" onChange={onFile} />
      {info && <div className="acc-msg">{info}</div>}
      {error && <div className="err">{error}</div>}
    </>
  );
}
