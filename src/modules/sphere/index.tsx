"use client";

// Public API of the sphere module. The sphere itself is an artifact (public/artifacts/sphere.html), a sealed page
// Arcanus can read, edit and run like the others; `body` and `useBody` are what it is told about Arcanus. AR is app
// code: the camera can't work in a sealed frame, so it keeps its own copy of the orb (orb.ts).
import dynamic from "next/dynamic";

export { body, useBody, type SphereState } from "./body";

/** The AR page: Arcanus's orb in your space, tracked by the 8th Wall engine. Its own chunk, fetched only on /ar. */
export const ArView = dynamic(() => import("./ArView"), { ssr: false });
export type { ArSession } from "./ArView";

// What a phone gets of an AR project (modules/studio makes them and puts them there: its View in AR panel).
export { hasOrb, imageMime, MAX_IMAGE_BYTES, WORLD_ID, validExperienceId } from "./experience";
export { deleteSavedExperience, listSavedExperiences, onThisDevice, publishExperience, readExperience, readExperienceModel } from "./experiences";
