// Puts the models that see on this device before they are first needed, without loading them: a picture shown with no
// network is then seen all the same. Off the main thread, since 270 MB arrive through it.
import { keepSmall, keepWeights } from "@/shared/model-store";
import "@/shared/net"; // told of Offline mode by the page (tellWorker), which stops a download
import { EYES, FINDER } from "./models";

const post = (message: unknown) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<{ type: string }>) => {
  if (data.type !== "load") return;
  try {
    // Transformers.js isn't here: only its place for files is, which both models are kept in.
    const env = { useCustomCache: false, customCache: null };
    // The finder first: it is the smaller, and answers by itself.
    const onBytes = (loaded: number, total: number) => post({ type: "progress", loaded, total, downloading: true });
    await keepWeights(env, FINDER.repo, [FINDER.weights], onBytes);
    await keepSmall(EYES.repo, EYES.settings);
    await keepWeights(env, EYES.repo, [EYES.weights], onBytes);
    post({ type: "ready" });
  } catch (err) {
    post({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
