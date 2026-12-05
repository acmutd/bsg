"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import BrandMark from "./brand-mark";
import "./landing.css";
import "./web-shell.css";

export default function WebShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return <>{children}</>;
  return <div className="web-document">
    <a className="document-skip" href="#document-content">Skip to content</a>
    <header className="bsg-landing privacy-nav">
      <nav aria-label="Main navigation" className="landing-nav">
        <Link href="/" aria-label="BSG home"><BrandMark /></Link>
        <a className="landing-source" href="https://github.com/acmutd/bsg" target="_blank" rel="noopener noreferrer">Open source <span aria-hidden="true">↗</span></a>
      </nav>
    </header>
    <main id="document-content" tabIndex={-1}>{children}</main>
  </div>;
}
