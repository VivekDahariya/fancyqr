"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Keeps server-rendered numbers current without a manual reload. It refreshes only while the
// tab is visible, and once right away when the tab becomes visible again. It fetches nothing
// itself: router.refresh() re-renders the same server page, so it shows exactly what the page
// already shows to the signed-in owner.
export function AutoRefresh({ intervalMs }: { intervalMs: number }) {
  const router = useRouter();
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const id = setInterval(tick, intervalMs);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [router, intervalMs]);
  return null;
}
