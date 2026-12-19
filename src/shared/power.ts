// Arcanus's power switch. Off: the sphere shuts down, it stops answering and listening, and the chat is locked.
// The models stay loaded in memory, so switching back on boots instantly instead of downloading again.
import { Store } from "./store";

const KEY = "arcanus_power_v1";
const BOOT_MS = 1100; // keep in step with BOOT and SHUT in sphere/orb.ts
const SHUT_MS = 800;

// Set once Arcanus has booted all the way on this device. From then on, opening it resumes where it was: no boot
// animation, no boot log, no greeting. The models still load into memory (a closed page lets go of them), but from
// what this device keeps, quietly. Only the power switch boots it again.
const BOOTED = "arcanus_booted_v1";

/** `changing` is true while the boot or shutdown animation plays. `resumed`: this open is a resume, not a boot. */
export const power = new Store({ on: true, changing: false, resumed: false });

/** This device has booted Arcanus once: every open after this resumes. */
export function markBooted() {
  try {
    localStorage.setItem(BOOTED, "yes");
  } catch {
    /* storage blocked: the next open boots again */
  }
}

let timer: number | undefined;

export function setPower(on: boolean, save = true) {
  power.set({ on, changing: true });
  window.clearTimeout(timer);
  timer = window.setTimeout(() => power.set({ changing: false }), on ? BOOT_MS : SHUT_MS);
  if (!save) return;
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* storage blocked: the choice lasts this session */
  }
}

/** Read the saved choice and boot (or stay off). Call once on the client. */
export function restorePower() {
  let on = true;
  let booted = false;
  try {
    on = localStorage.getItem(KEY) !== "off";
    booted = localStorage.getItem(BOOTED) === "yes";
  } catch {
    /* storage blocked: Arcanus starts on */
  }
  if (on && !booted) setPower(true, false);
  else power.set({ on, changing: false, resumed: on });
}
