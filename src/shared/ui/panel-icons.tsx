import { createLucideIcon } from "lucide-react";

const FRAME = { width: "18", height: "18", x: "3", y: "3", rx: "2" };
/** Where the chat goes, as the part of the window that is filled in: the column at the right, or the main section. */
export const AtRight = createLucideIcon("AtRight", [
  ["rect", { ...FRAME, key: "frame" }],
  ["rect", { x: "14", y: "6.5", width: "4", height: "11", rx: "1", fill: "currentColor", stroke: "none", key: "part" }],
]);
export const InMain = createLucideIcon("InMain", [
  ["rect", { ...FRAME, key: "frame" }],
  ["rect", { x: "6", y: "6.5", width: "8", height: "11", rx: "1", fill: "currentColor", stroke: "none", key: "part" }],
]);
