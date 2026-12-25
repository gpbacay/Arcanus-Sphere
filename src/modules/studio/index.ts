"use client";

// Public API of the studio module: the AR projects, what is in them, and what Arcanus can make in them. The AR Engine's
// page (public/artifacts/sphere.html) draws them and is where you change them; it is sealed, and reaches this through
// modules/artifacts/studio.ts. The chat asks through studioCommand and studioAction.
import dynamic from "next/dynamic";

export { exportAs, savedStudioCard, sheetOf, showCard, studioAction, type StudioCard } from "./act";
export { claimsStudioWork, noteStudio, studioCommand, type StudioCommand } from "./command";
export { writeSvg } from "./drawing";
export { sayMaking } from "./making";
export { isLive } from "./publish";
export { GROUPS, RECIPES, recipeOf, settle, type Param, type Recipe } from "./recipes";
export { colorOf, HOME, LOOKS, MAX_FILE, nameOf, ORB_R, poseOf, reach, saySize, sayVolume, validId, type Look, type Making, type Pose, type Project, type Settings, type Thing, type Track, type Vec } from "./shape";
export { addFile, addOrb, changeThings, copyProject, copyThing, glbOf, inOrder, makeThings, newProject, openNow, openProject, pick, printOf, projectBy, redo, removeProject, removeThings, renameProject, saveNow, orderThing, setThumb, setTrack, showProjects, studio, studioReady, undo, type Patch } from "./store";

/** View in AR, beside the AR Engine (app/Arcanus.tsx): how a phone tracks the open project, and the code that opens it there. */
export const ArLink = dynamic(() => import("./ArLink"), { ssr: false });
