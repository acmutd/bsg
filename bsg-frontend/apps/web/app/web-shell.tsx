"use client";

import { ReactNode } from "react";
import { usePathname } from "next/navigation";
import Navbar from "@bsg/components/navbar";

export default function WebShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/") return <>{children}</>;
  return <><Navbar/><main className="min-h-screen pt-[64px] flex flex-col items-center justify-center">{children}</main></>;
}
