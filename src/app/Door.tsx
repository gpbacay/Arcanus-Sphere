"use client";

// The front door. Arcanus is only loaded for someone signed in: a visitor gets the landing page, and none of its code.
import dynamic from "next/dynamic";
import { useSyncExternalStore, type ReactNode } from "react";
import { signedIn } from "@/shared/signed-in";

const Arcanus = dynamic(() => import("./Arcanus"), { ssr: false });
const never = () => () => undefined; // signing in and out each load the page or leave it (modules/account)

export function Door({ children }: { children: ReactNode }) {
  return useSyncExternalStore(never, signedIn, () => false) ? <Arcanus /> : children;
}
