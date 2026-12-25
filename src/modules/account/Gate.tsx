"use client";

import { useEffect, type ReactNode } from "react";
import { useStore } from "@/shared/store";
import { account, restoreAccount } from "./session";
import { SignIn } from "./SignIn";

/** Arcanus for whoever is signed in; the sign-in form until someone is. */
export function Gate({ children }: { children: ReactNode }) {
  const { user, ready } = useStore(account);
  useEffect(restoreAccount, []);
  if (!ready) return null;
  return user ? children : <SignIn />;
}
