// The code editor's minimap: the file an eighth of its size down the right side, with a mark over the part on screen. The text
// and the mark are both placed by the editor's own line heights, wrapped lines as tall as they are there, so the mark is over
// the very lines you see. Press or drag it to scroll. Drawn at most once a frame, and only when what it shows changed: while
// a file it shows whole scrolls, only the mark moves.
import { highlightingFor, syntaxTree } from "@codemirror/language";
import { EditorView, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { highlightTree } from "@lezer/highlight";
import { placed, rowStarts, SCALE, scrollFor, type Page } from "./minimap-place";

const PAD = 4; // px before the text
const TALL = 400; // rows: a line of more (a minified file) is cut into even ones, and only those on the map are read

/** A line of the file, or a fold of several, as the editor lays it out: where its text is, and its top and height in px. */
type Line = { from: number; to: number; top: number; height: number };
type Look = { page: Page; from: number; lines: Line[] | null; selected: { top: number; height: number }[]; width: number; cols: number };

class Minimap {
  private dom = document.createElement("div");
  private canvas = document.createElement("canvas");
  private mark = document.createElement("div");
  private colors = new Map<string, string>();
  private stale = true; // what is drawn isn't what the file is now
  private drawn = -1; // where in the file the map starts, as drawn
  private page: Page = { total: 0, view: 0, scroll: 0, height: 0 };
  private held: { y: number; top?: number } | null = null; // where it was pressed, and the mark's top then
  private measure = { key: this, read: () => this.read(), write: (look: Look) => this.write(look) };

  constructor(private view: EditorView) {
    this.dom.className = "cm-minimap";
    this.mark.className = "cm-minimap-mark";
    this.dom.ariaHidden = "true"; // the scrollbar again, for a pointer
    this.dom.append(this.canvas, this.mark);
    this.dom.onmousedown = (e) => e.preventDefault(); // the text keeps the cursor
    this.dom.onpointerdown = (e) => this.press(e);
    this.dom.onpointermove = (e) => this.drag(e);
    this.dom.onlostpointercapture = () => this.hold(null);
    view.scrollDOM.insertBefore(this.dom, view.contentDOM.nextSibling);
    view.requestMeasure(this.measure);
  }

  update(u: ViewUpdate) {
    if (u.docChanged || u.geometryChanged || u.selectionSet || syntaxTree(u.startState) !== syntaxTree(u.state)) this.stale = true;
    else if (!u.viewportChanged) return;
    u.view.requestMeasure(this.measure);
  }
  scrolled() {
    this.view.requestMeasure(this.measure);
  }
  destroy() {
    this.dom.remove();
  }

  private hold(at: Minimap["held"]) {
    this.held = at;
    this.mark.toggleAttribute("data-held", !!at);
  }
  /** On the mark, it is taken as it is; elsewhere, the line that is there comes to the middle of the screen first. */
  private press(e: PointerEvent) {
    if (e.button) return;
    const { view, page } = this;
    const y = e.clientY - this.dom.getBoundingClientRect().top;
    const now = placed(page);
    if (y < now.top || y > now.top + now.size) {
      const at = now.from + y / SCALE;
      const line = view.lineBlockAtHeight(at - view.documentPadding.top);
      // By the line, not the px: those of lines not drawn yet are a guess. But one taller than the screen has no one middle.
      if (line.height > page.view) view.scrollDOM.scrollTop = at - page.view / 2;
      else view.dispatch({ effects: EditorView.scrollIntoView(line.from, { y: "center" }) });
    }
    this.dom.setPointerCapture(e.pointerId);
    this.hold({ y: e.clientY });
  }
  private drag(e: PointerEvent) {
    if (!this.held) return;
    this.held.top ??= placed(this.page).top; // it has scrolled to where it was pressed by now
    this.view.scrollDOM.scrollTop = scrollFor(this.held.top + e.clientY - this.held.y, this.page);
  }

  private read(): Look {
    const { view } = this;
    const { clientHeight: height, scrollTop: scroll } = view.scrollDOM;
    const pad = view.documentPadding.top;
    const page = { total: view.contentHeight, view: height, scroll, height };
    const { from } = placed(page);
    const width = this.dom.clientWidth;
    const cols = Math.max(1, Math.floor((view.contentDOM.clientWidth - 8) / view.defaultCharacterWidth));
    const look: Look = { page, from: from - pad, lines: null, selected: [], width, cols };
    if (!height || (!this.stale && from - pad === this.drawn)) return look;
    // The lines the map has the height for, from the first it shows. A fold is one line, down to where it starts.
    look.lines = [];
    const { doc, selection } = view.state;
    const end = look.from + height / SCALE;
    for (let block = view.lineBlockAtHeight(Math.max(0, look.from)); block.top < end; block = view.lineBlockAt(block.to + 1)) {
      look.lines.push({ from: block.from, to: doc.lineAt(block.from).to, top: block.top, height: block.height });
      if (block.to >= doc.length) break;
    }
    for (const range of selection.ranges) {
      if (range.empty) continue;
      const [top, bottom] = [view.lineBlockAt(range.from).top, view.lineBlockAt(range.to).bottom];
      if (bottom > look.from && top < end) look.selected.push({ top, height: bottom - top });
    }
    return look;
  }

  private write({ page, from, lines, selected, width, cols }: Look) {
    this.page = page;
    const { top, size } = placed(page);
    this.dom.style.height = `${page.height}px`;
    this.mark.style.height = `${size}px`;
    this.mark.style.transform = `translateY(${top}px)`;
    this.mark.hidden = page.total <= page.view + 1; // all of it is on screen
    if (!lines) return;
    this.stale = false;
    this.drawn = from;
    const { view, canvas } = this;
    const dots = Math.max(2, window.devicePixelRatio);
    const [w, h] = [Math.round(width * dots), Math.round(page.height * dots)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dots, 0, 0, dots, 0, 0);
    ctx.clearRect(0, 0, width, page.height);
    ctx.fillStyle = this.color("cm-minimap-selected");
    for (const part of selected) ctx.fillRect(0, (part.top - from) * SCALE, width, part.height * SCALE);

    // A row of the map is as tall as a line there; its letters are narrowed when it takes that for a whole row to fit.
    const high = view.defaultLineHeight;
    ctx.font = `${high * SCALE}px ${getComputedStyle(view.scrollDOM).fontFamily}`;
    ctx.textBaseline = "middle";
    const letter = ctx.measureText("0").width || 1;
    const step = Math.min(letter, (width - PAD * 2) / cols);
    const { state } = view;
    const tree = syntaxTree(state);
    const looks = { style: (tags: Parameters<typeof highlightingFor>[1]) => highlightingFor(state, tags) };
    const plain = this.color("");
    for (const line of lines) {
      const rows = Math.max(1, Math.round(line.height / high));
      const above = rows > TALL ? Math.max(0, Math.floor((from - line.top) / high)) : 0; // rows over the map's start, not read
      const start = line.from + above * cols;
      const text = state.sliceDoc(start, rows > TALL ? Math.min(line.to, start + TALL * 2 * cols) : line.to);
      if (!text.trim()) continue;
      const starts = rows > TALL ? Array.from({ length: Math.ceil(text.length / cols) }, (_, i) => i * cols) : rowStarts(text, cols, rows);
      const spans: { from: number; to: number; look: string }[] = [];
      let done = 0;
      highlightTree(tree, looks, (a, b, look) => {
        if (a - start > done) spans.push({ from: done, to: a - start, look: "" });
        spans.push({ from: Math.max(0, a - start), to: (done = b - start), look });
      }, start, start + text.length);
      if (done < text.length) spans.push({ from: done, to: text.length, look: "" });
      let i = 0;
      starts.forEach((first, row) => {
        const last = Math.min(starts[row + 1] ?? text.length, first + cols);
        const y = (line.top + (above + row + 0.5) * high - from) * SCALE;
        for (; i < spans.length && spans[i].from < last; i++) {
          const span = spans[i];
          const [a, b] = [Math.max(span.from, first), Math.min(span.to, last)];
          const words = text.slice(a, b);
          if (words.trim()) {
            ctx.fillStyle = span.look ? this.color(span.look) : plain;
            ctx.fillText(words, PAD + (a - first) * step, y, (b - a) * step);
          }
          if (span.to > last) break; // it goes on in the next row
        }
      });
    }
  }

  /** The colour the editor gives a class. */
  private color(look: string) {
    let color = this.colors.get(look);
    if (!color) {
      const sample = document.createElement("span");
      sample.className = look;
      this.dom.append(sample);
      this.colors.set(look, (color = getComputedStyle(sample).color));
      sample.remove();
    }
    return color;
  }
}

export const minimap = [
  ViewPlugin.fromClass(Minimap, {
    eventObservers: {
      scroll() {
        this.scrolled();
      },
    },
  }),
  EditorView.baseTheme({
    // Its width is the stylesheet's, never set from here: the text would wrap again after the editor had measured it, and the
    // line numbers would stand beside other lines.
    ".cm-minimap": { position: "sticky", zIndex: 1, top: 0, right: 0, flex: "none", width: "min(120px, 16.67%)", overflow: "hidden", boxShadow: "inset 1px 0 0 var(--outline-variant)", backgroundColor: "var(--surface)", cursor: "default", touchAction: "none", userSelect: "none" },
    ".cm-minimap canvas": { display: "block", width: "100%", height: "100%" },
    ".cm-minimap-mark": { position: "absolute", top: 0, right: 0, left: 0, backgroundColor: "color-mix(in srgb, var(--on-surface) 12%, transparent)" },
    ".cm-minimap-mark:hover": { backgroundColor: "color-mix(in srgb, var(--on-surface) 18%, transparent)" },
    ".cm-minimap-mark[data-held]": { backgroundColor: "color-mix(in srgb, var(--on-surface) 24%, transparent)" },
    ".cm-minimap-selected": { color: "color-mix(in srgb, var(--primary) 30%, transparent)" },
  }),
];
