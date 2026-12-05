"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Retired web prototypes now lead to the extension entry point. */
export default function LegacyRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/"); }, [router]);
  return <p role="status">Continue to <a href="/">BSG</a></p>;
}
