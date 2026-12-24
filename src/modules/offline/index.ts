"use client";

import { useSyncExternalStore } from "react";
import { online, watchNet } from "@/shared/net";
import { Store } from "@/shared/store";

/** How much of Arcanus itself (its code, fonts, maps' outlines and small models: public/offline.json) is on this device,
 *  as the service worker counts it. `off`: nothing keeps it here, and why. */
export const appKept = new Store<{ have: number; total: number; off?: "dev" | "unsupported" }>({ have: 0, total: 0 });

/** Ask the service worker to keep the whole app. On every visit: what a visit before didn't finish goes on from there.
 *  With the files this page loaded before the worker took over, for a build without a list of its files. */
const keepApp = () =>
  navigator.serviceWorker.controller?.postMessage({ type: "keep", urls: [location.href, ...performance.getEntriesByType("resource").map((e) => e.name)] });

let registered: Promise<void> | null = null;
/**
 * Register the offline service worker and resolve once it controls the page, so every download the engines start
 * (worker chunks, the ONNX runtime, ARC 1) goes through it and is cached. Development unregisters it instead, so
 * stale caches never hide code changes. Never rejects: without a service worker Arcanus still runs, just not offline.
 */
export const offlineReady = () => (registered ??= register());

async function register() {
  // Ask the browser not to evict ~270 MB of models under storage pressure, so they download once per device.
  // First, and in development too: the model caches (Cache API) don't depend on the service worker.
  void navigator.storage?.persist?.();
  if (!("serviceWorker" in navigator)) return appKept.set({ off: "unsupported" });
  const worker = navigator.serviceWorker;
  try {
    if (process.env.NODE_ENV !== "production") {
      appKept.set({ off: "dev" });
      for (const reg of await worker.getRegistrations()) await reg.unregister();
      return;
    }
    worker.addEventListener("message", ({ data }) => data?.type === "kept" && appKept.set({ have: data.have, total: data.total }));
    worker.addEventListener("controllerchange", keepApp); // the first worker, or a new version of it, took over
    window.addEventListener("online", keepApp);
    await worker.register("/sw.js");
    if (worker.controller) keepApp();
    else
      await Promise.race([
        new Promise((resolve) => worker.addEventListener("controllerchange", resolve, { once: true })),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
  } catch {
    appKept.set({ off: "unsupported" }); // no offline support in this browser session
  }
}

/** Whether the internet may be reached: there is a network, and Offline mode is off (shared/net.ts). */
export function useOnline() {
  return useSyncExternalStore(watchNet, online, () => true);
}
