import type { Metadata } from "next";
import Arcanus from "../Arcanus";

export const metadata: Metadata = { title: "Create an account | Arcanus" };

// Arcanus itself, whose door is the form (modules/account Gate): its models start loading behind it, and once you are in
// the address becomes "/" without loading anything again.
export default Arcanus;
