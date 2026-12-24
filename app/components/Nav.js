"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import "./nav.css";

const PAGES = [
  { href: "/", label: "Home" },
  { href: "/history", label: "History" },
  { href: "/resize", label: "Resize" },
  { href: "/remove-bg", label: "Remove BG" },
  { href: "/remove-bg-special", label: "Remove BG Special" },
];

export default function Nav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  const current =
    PAGES.find((p) => p.href === path) ||
    PAGES.find((p) => p.href !== "/" && path.startsWith(`${p.href}/`)) ||
    PAGES[0];

  return (
    <nav className="nav">
      <button
        type="button"
        className="nav-btn"
        aria-label="Menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span />
        <span />
        <span />
      </button>
      <span className="nav-title">{current.label}</span>
      {open && (
        <>
          <div className="nav-back" onClick={() => setOpen(false)} />
          <div className="nav-menu">
            {PAGES.map((p) => (
              <Link key={p.href} href={p.href} className={p.href === path ? "on" : ""}>
                {p.label}
              </Link>
            ))}
          </div>
        </>
      )}
    </nav>
  );
}
