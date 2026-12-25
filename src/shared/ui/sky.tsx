import "./sky.css";

/** The sky behind the front pages (the landing page, signing in): four patches of the app's cyan under a print grain.
 *  `adrift`: they move, each at its own pace. Its parent needs `isolation: isolate`. */
export function Sky({ adrift = false }: { adrift?: boolean }) {
  return (
    <div className="sky" data-adrift={adrift || undefined} aria-hidden>
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
