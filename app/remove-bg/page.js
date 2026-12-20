"use client";

import { useState } from "react";
import ImagePicker from "../components/ImagePicker";
import BgRemover from "../components/BgRemover";

export default function RemoveBgPage() {
  const [blob, setBlob] = useState(null);
  const [id, setId] = useState(0);

  function onPick(b) {
    setBlob(b);
    setId((n) => n + 1);
  }

  return (
    <main className="wrap">
      <h1>Remove BG</h1>
      <p className="sub">Transparent PNG at the original size. No quality loss.</p>
      <ImagePicker onPick={onPick} />
      {blob && <BgRemover key={id} blob={blob} />}
    </main>
  );
}
