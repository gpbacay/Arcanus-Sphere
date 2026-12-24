// gpbacay-arcane ships no types; these cover the parts Arcanus uses.
declare module "gpbacay-arcane/web" {
  export type Distribution = Record<string, number>;

  export interface Classification {
    label: string | null;
    confidence: number;
    distribution: Distribution;
    source?: string;
    latency_ms?: number;
  }

  export interface ToolSpec {
    name: string;
    description: string;
    parameters: { name: string; type?: string; description?: string; required?: boolean; enum?: string[] }[];
  }

  export interface ToolRun {
    function_calls: { name: string; arguments: Record<string, unknown> }[];
    confidence: number | null;
    reasoning: string;
    latency_ms?: number;
  }

  export interface Arc1Agent {
    classify(text: string, labels: string[], opts?: { task?: string; descriptions?: Record<string, string> }): Promise<Classification>;
    run(prompt: string, tools: ToolSpec[], opts?: { toolPrior?: Record<string, number> }): Promise<ToolRun>;
    /** What the text is about, as 128 numbers of length 1: the nearer two of them, the more alike. */
    embed(text: string): Promise<number[]>;
    close(): Promise<void> | void;
  }

  export function load(options?: { model?: string; config?: string; wasmPaths?: string }): Promise<Arc1Agent>;
}

declare module "gpbacay-arcane/hippocampus" {
  import type { Arc1Agent, Classification } from "gpbacay-arcane/web";
  import type { Occipital } from "gpbacay-arcane/occipital";

  export interface Neighbor {
    text: string;
    label: string | null;
    score: number;
  }

  /** A remembered example, as toJSON() writes it and the `memory` option reads it. */
  export interface Example {
    text: string;
    label: string | null;
    arguments?: Record<string, unknown>;
    /** "auto" for an example observe() learned; absent for one remember()ed. */
    source?: string;
  }

  export class Hippocampus {
    constructor(
      model?: Arc1Agent | null,
      options?: { k?: number; weight?: number; occipital?: Occipital | null; memory?: Example[]; maxSize?: number | null; confident?: number }
    );
    remember(text: string, label: string | null): string;
    /** Learn from an outcome; stores only what the memory doesn't already decide confidently. The new id, or null. */
    observe(text: string, label: string | null): Promise<string | null>;
    forget(text: string): boolean;
    toJSON(): Example[];
    neighbors(text: string, labels?: string[] | null): Neighbor[];
    classify(
      text: string,
      labels: string[],
      opts?: { task?: string; descriptions?: Record<string, string> }
    ): Promise<Classification & { neighbors: Neighbor[] }>;
  }
}

declare module "gpbacay-arcane/occipital" {
  export function chunk(text: string, size?: number, overlap?: number): string[];
  export class Occipital {
    constructor(options?: { weight?: number; sharpness?: number; minCoverage?: number; maxDf?: number });
  }
}

// The runtime ARC 1 imports, for suggest.worker.ts to set its threads. It has types, but its package.json hides them for
// this one entry; those of its WASM build are the same.
declare module "onnxruntime-web" {
  export * from "onnxruntime-web/wasm";
}
