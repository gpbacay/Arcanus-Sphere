// Public API of the device module: Arcanus on this computer (specs, apps, and computer use through /api/device).
export { deviceSpecs, openApp, operate, operateSteps, writeNote } from "./client";
export { deviceCommand, deviceUsed, lastDeviceUse, movedOn, plainText, risky, sentTooSoon, type Command, type Specs } from "./command";
