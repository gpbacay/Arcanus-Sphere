// Public API of the device module: Arcanus on this computer (specs, apps, and computer use through /api/device).
export { askToUse, deviceSpecs, findApp, openDocument, openInstalled, operate, operateSteps, permitted, writeNote } from "./client";
export { deviceCommand, deviceUsed, lastDeviceUse, movedOn, plainText, risky, sentTooSoon, type Command, type Specs } from "./command";
