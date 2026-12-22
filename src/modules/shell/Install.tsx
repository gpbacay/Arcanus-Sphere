"use client";

import { Download } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

// Install Arcanus on a phone, from the menu (AppNav). Shown only on a phone-sized screen (CSS) and never once installed.
// Where the browser offers its install prompt (Chromium), the button opens it; elsewhere (Safari on iOS) it shows the
// steps to add Arcanus to the home screen.

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

// The browser can offer the prompt before the bar mounts: kept here for when it does.
let offered: InstallPrompt | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    offered = e as InstallPrompt;
  });
}

/** Running as the installed app. */
const installed = () =>
  matchMedia("(display-mode: standalone)").matches || matchMedia("(display-mode: window-controls-overlay)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Installed already, as a browser tab can tell (only Chromium on Android answers). */
async function installedElsewhere() {
  const nav = navigator as Navigator & { getInstalledRelatedApps?: () => Promise<unknown[]> };
  return nav.getInstalledRelatedApps ? nav.getInstalledRelatedApps().then((apps) => apps.length > 0, () => false) : false;
}

function steps() {
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))
    return ["Tap the Share button in Safari.", "Choose Add to Home Screen.", "Tap Add."];
  if (/Android/i.test(ua)) return ["Open the browser menu.", "Tap Install app or Add to Home screen.", "Confirm to install."];
  return ["Use the install icon in the address bar, or open the browser menu.", "Choose Install Arcanus.", "Confirm to install."];
}

export function InstallButton() {
  const id = useId();
  const pop = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  const [prompt, setPrompt] = useState<InstallPrompt | null>(null);

  useEffect(() => {
    if (installed()) return;
    let live = true;
    void installedElsewhere().then((yes) => {
      if (!live || yes) return;
      setPrompt(offered);
      setShown(true);
    });
    const onOffer = (e: Event) => {
      e.preventDefault();
      setPrompt((offered = e as InstallPrompt));
    };
    const onInstalled = () => {
      offered = null;
      pop.current?.hidePopover?.();
      setPrompt(null);
      setShown(false);
    };
    window.addEventListener("beforeinstallprompt", onOffer);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      live = false;
      window.removeEventListener("beforeinstallprompt", onOffer);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!shown) return null;

  async function install() {
    if (!prompt) return;
    // A prompt is shown once; the browser offers another later.
    offered = null;
    setPrompt(null);
    await prompt.prompt();
    if ((await prompt.userChoice).outcome === "accepted") setShown(false);
  }

  return (
    <>
      <button
        type="button"
        className="side-item install-btn"
        aria-label="Install Arcanus"
        title="Install Arcanus"
        popoverTarget={prompt ? undefined : id}
        onClick={prompt ? install : undefined}
      >
        <Download size={18} aria-hidden />
        <span>Install Arcanus</span>
      </button>
      {prompt ? null : (
        <div ref={pop} id={id} popover="auto" className="menu info-pop">
          <p>
            <strong>Install Arcanus</strong>
          </p>
          <ol>
            {steps().map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
    </>
  );
}
