"use client";

// Public API of the sphere module. The sphere itself is an artifact (public/artifacts/sphere.html), a sealed page
// Arcanus can read, edit and run like the others; `body` and `useBody` are what it is told about Arcanus. AR is app
// code: the camera can't work in a sealed frame, so it keeps its own copy of the orb (orb.ts).
import dynamic from "next/dynamic";

export { body, useBody, type SphereState } from "./body";

/** The AR page: Arcanus's orb in your space, tracked by the 8th Wall engine. Its own chunk, fetched only on /ar. */
export const ArView = dynamic(() => import("./ArView"), { ssr: false });
export type { ArSession } from "./ArView";

/** View in AR, one of the Artifacts pane's pages (app/Arcanus.tsx): the way to the AR page. Its QR code is its own chunk. */
export const ArLink = dynamic(() => import("./ArLink"), { ssr: false });

export { WORLD_ID, validExperienceId } from "./experience";
export { readExperience } from "./experiences";
