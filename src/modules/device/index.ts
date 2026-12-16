// Public API of the device module: Arcanus on this computer (specs, apps, and computer use through /api/device).
export { deviceSpecs, openApp, operate } from "./client";
export { deviceCommand, deviceUsed, lastDeviceUse, movedOn, risky, type Command, type Specs } from "./command";
