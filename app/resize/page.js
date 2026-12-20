"use client";

import { useState } from "react";
import ImagePicker from "../components/ImagePicker";
import PairCropper from "../components/PairCropper";

export default function ResizePage() {
  const [blob, setBlob] = useState(null);
  const [id, setId] = useState(0);

  function onPick(b) {
    setBlob(b);
    setId((n) => n + 1);
  }

  return (
    <main className="wrap">
      <h1>Resize</h1>
      <p className="sub">Landscape 16:9 and portrait 9:16 crops. Original pixels, no quality loss.</p>
      <ImagePicker onPick={onPick} />
      {blob && <PairCropper key={id} blob={blob} native />}
    </main>
  );
}
