import type { Metadata } from "next";
import { LandingPage } from "@/modules/landing";
import { MARK_SIGNED_IN } from "@/shared/signed-in";
import { Door } from "./Door";

export const metadata: Metadata = {
  title: "Arcanus | An AI of your own, online or offline",
  description: "Arcanus thinks, speaks and listens in your browser. No API key, and it keeps working with no internet.",
};

/** "/": the landing page, and Arcanus itself for someone signed in on this device. */
export default function Page() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: MARK_SIGNED_IN }} />
      <Door>
        <LandingPage />
      </Door>
    </>
  );
}
