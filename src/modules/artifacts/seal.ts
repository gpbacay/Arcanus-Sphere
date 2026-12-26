// What every file artifact starts from. An artifact is code out of a file, so it runs sealed: a sandboxed frame with
// no origin (it can't reach Arcanus's files, storage or device service) under a policy with no network (what it is
// shown never leaves the device). Sealed, it can't load Arcanus's stylesheet or fonts either, so they are handed in:
// the design tokens as CSS variables, the fonts inside the page as data: URLs, and the rules a Chain of Thought is drawn with.
import { SEALED_CSP } from "@/shared/sealed";

/** The Material 3 tokens of app/globals.css an artifact may use, by name. */
const TOKENS = [
  // Surfaces, text and lines.
  "surface-container-lowest", "surface", "surface-container-low", "surface-container", "surface-container-high",
  "surface-container-highest", "on-surface", "on-surface-variant", "outline", "outline-variant", "inverse-surface",
  "inverse-on-surface", "scrim",
  // Colour roles, and the three that tell state.
  "primary", "on-primary", "primary-container", "on-primary-container", "secondary", "on-secondary", "secondary-container",
  "on-secondary-container", "tertiary", "on-tertiary", "tertiary-container", "on-tertiary-container", "error", "on-error",
  "error-container", "on-error-container", "ok", "think", "speak",
  // Shape, state layers, elevation, motion, and the hover fills.
  "shape-xs", "shape-sm", "shape-md", "shape-lg", "shape-xl", "shape-full", "state-hover", "state-focus", "state-pressed",
  "disabled", "elevation-2", "elevation-3", "ease", "t-short", "t-medium", "t-long", "fill-1", "fill-2", "fill-3", "gap",
  // The rows at the head of a pane, so an artifact's line up with the File System's beside it.
  "strip-h", "toolbar-h",
  // Type: the families, and the roles (used with `font:`).
  "font-ui", "font-mono", "title-large", "title-medium", "title-small", "body-medium", "body-small", "label-large",
  "label-medium", "label-small",
];

/**
 * Pages made before Material 3 (the ones in .arcanus/artifacts, made from a template or by hand) name the old tokens. They
 * keep working: each old name is given as the Material 3 token that replaced it. Nothing Arcanus ships reads these.
 * `--surface` is the exception: it used to be a hover fill and is now the pane's tone.
 */
const LEGACY: Record<string, string> = {
  "bg-root": "var(--surface-container-lowest)", line: "var(--outline-variant)", "line-strong": "var(--outline)", tick: "transparent",
  "surface-2": "var(--fill-2)", "surface-3": "var(--fill-3)", text: "var(--on-surface)", "text-muted": "var(--on-surface-variant)",
  "text-faint": "var(--outline)", accent: "var(--primary)", "accent-hot": "var(--on-primary-container)", "accent-ink": "var(--on-primary)",
  "accent-soft": "color-mix(in srgb, var(--primary) 12%, transparent)", "accent-glow": "none", danger: "var(--error)",
  "danger-soft": "color-mix(in srgb, var(--error) 14%, transparent)", r: "var(--shape-md)", "r-sm": "var(--shape-sm)",
  glass: "var(--surface-container)", "glass-sheen": "none", "glass-blur": "none", "glass-shadow": "none",
};

/**
 * In every artifact, before its own code: `arcanus.call(name, ...args)` and `arcanus.on(topic, fn)`, the bridge's two
 * ends (bridge.ts), and `arcanus.modules(name, paths)`, a library's ES modules linked as blob: URLs (modules.ts). A web link pressed opens in a tab of your browser, unless the page handled the press itself. An
 * error the page doesn't catch, thrown or rejected, is sent to its pane, which shows it: sealed, a page has no console.
 */
const BRIDGE = `(()=>{let n=0;const waiting=new Map(),subs={};
addEventListener("message",(e)=>{if(e.source!==parent)return;const d=e.data||{};
if(d.arcanus==="reply"){const p=waiting.get(d.id);waiting.delete(d.id);if(p)"error"in d?p[1](new Error(d.error)):p[0](d.result);}
else(subs[d.arcanus]||[]).forEach((fn)=>fn(d));});
window.arcanus={call:(name,...args)=>new Promise((ok,fail)=>{const id=++n;waiting.set(id,[ok,fail]);parent.postMessage({arcanus:"call",id,name,args},"*");}),
on:(topic,fn)=>{(subs[topic]||=[]).push(fn);},
modules:async(name,paths)=>{const got=await arcanus.call("modules",name,paths),urls=[];
for(const text of got.modules)urls.push(URL.createObjectURL(new Blob([text.replace(/@lib:([0-9]+)/g,(m,i)=>urls[i])],{type:"text/javascript"})));
return Promise.all(got.entries.map((i)=>import(urls[i])));}};
addEventListener("click",(e)=>{const a=e.target.closest&&e.target.closest("a[href]");if(!a||e.defaultPrevented||!/^https?:/i.test(a.href))return;e.preventDefault();arcanus.call("open",a.href).catch(()=>{});});
const fault=(error,line)=>parent.postMessage({arcanus:"error",error:String(error||"Something went wrong").slice(0,300),line},"*");
addEventListener("error",(e)=>fault(e.message,e.lineno));
addEventListener("unhandledrejection",(e)=>fault(e.reason&&e.reason.message||e.reason));
})();`;

const dataUrl = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

const styles = () =>
  [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules];
    } catch {
      return []; // another origin's sheet
    }
  });

/** The rules of app/globals.css a Chain of Thought is drawn with (`.cot`, `.cot-*`), as text: an artifact that shows one, as
 *  the Planner does, has the chat's own rail, dots and motion, and changes with it. */
const chainRules = (rules: Iterable<CSSRule> = styles()): string =>
  [...rules]
    .map((rule) => {
      if (rule instanceof CSSKeyframesRule) return rule.name.startsWith("cot-") ? rule.cssText : "";
      if (rule instanceof CSSStyleRule) {
        // Only its own part of a selector it shares with others: an artifact's buttons are its own.
        const own = rule.selectorText.split(/,(?![^(]*\))/).filter((part) => /\.cot(?![a-z\d])/i.test(part));
        return own.length ? `${own.join(",")}{${rule.style.cssText}}` : "";
      }
      if (!(rule instanceof CSSMediaRule || rule instanceof CSSSupportsRule)) return "";
      const inside = chainRules(rule.cssRules);
      return inside && `${rule.cssText.split("{")[0]}{${inside}}`;
    })
    .join("");

/** Arcanus's fonts as @font-face rules that carry the font itself. Only the Latin faces: the rest are never drawn. */
async function fonts() {
  const faces = styles().filter((rule): rule is CSSFontFaceRule => {
    if (!(rule instanceof CSSFontFaceRule)) return false;
    const range = rule.style.getPropertyValue("unicode-range");
    return !range || /U\+0+-0*FF\b/i.test(range);
  });
  const carried = await Promise.all(
    faces.map(async (face) => {
      const url = face.cssText.match(/url\("?([^")]+)"?\)/)?.[1];
      if (!url) return face.cssText; // a local fallback face: nothing to fetch
      const file = await fetch(new URL(url, face.parentStyleSheet?.href ?? location.href)).then((res) => (res.ok ? res.blob() : null), () => null);
      return file ? face.cssText.replace(url, await dataUrl(file)) : ""; // without it the page falls back to a system font
    }),
  );
  return carried.join("");
}

let made: Promise<string> | null = null;

/** The head of every artifact's page: the seal, the fonts, the tokens and a plain base. Made once. */
export const seal = () =>
  (made ??= fonts().then((faces) => {
    const root = getComputedStyle(document.documentElement);
    const tokens = [...TOKENS.map((name) => `--${name}:${root.getPropertyValue(`--${name}`)}`), ...Object.entries(LEGACY).map(([name, value]) => `--${name}:${value}`)].join(";");
    return (
      `<!doctype html><meta charset="utf-8">` +
      `<meta http-equiv="Content-Security-Policy" content="${SEALED_CSP}">` +
      `<style>${faces}:root{color-scheme:dark;${tokens}}` +
      `html,body{height:100%;margin:0}` +
      // Transparent: the pane's plate shows through unless the artifact paints its own.
      `body{background:transparent;color:var(--on-surface);font:var(--body-medium);-webkit-font-smoothing:antialiased}` +
      `*{scrollbar-width:thin;scrollbar-color:var(--outline-variant) transparent}` +
      `::selection{background:color-mix(in srgb,var(--primary) 30%,transparent)}` +
      `:focus-visible{outline:2px solid var(--primary);outline-offset:2px}` +
      `@keyframes pulse{50%{opacity:.3}}${chainRules()}</style>` +
      `<script>${BRIDGE}</script>`
    );
  }));
