import { createContext, useContext, type ReactNode } from "react";
import { type Block, type Inline, parseMarkdown } from "@/shared/markdown";

/** What opens a [[link]] to a note. Where nothing does (the chat), a link shows as its name. */
export const WikiLinks = createContext<((target: string) => void) | null>(null);

function WikiLink({ target, children }: { target: string; children: ReactNode }) {
  const open = useContext(WikiLinks);
  if (!open) return <span className="md-wiki">{children}</span>;
  return (
    <button type="button" className="md-wiki" title={`Open ${target}`} onClick={() => open(target)}>
      {children}
    </button>
  );
}

function nodes(list: Inline[], key: string): ReactNode[] {
  return list.map((node, index) => {
    const id = `${key}-${index}`;
    if (typeof node === "string") return node;
    if ("br" in node) return <br key={id} />;
    if ("n" in node) return <sup key={id} className="md-cite">[{node.n}]</sup>;
    if ("c" in node) return <code key={id}>{node.c}</code>;
    if ("b" in node) return <strong key={id}>{nodes(node.b, id)}</strong>;
    if ("i" in node) return <em key={id}>{nodes(node.i, id)}</em>;
    if ("s" in node) return <del key={id}>{nodes(node.s, id)}</del>;
    if ("task" in node) return <input key={id} type="checkbox" className="md-task" checked={node.task} readOnly disabled aria-label={node.task ? "Done" : "To do"} />;
    if ("w" in node)
      return (
        <WikiLink key={id} target={node.w}>
          {nodes(node.v, id)}
        </WikiLink>
      );
    // In no words but its own site's, it says where what stands before it is from: a small mark, not a word of the text.
    const mark = node.v.length === 1 && typeof node.v[0] === "string" && URL.canParse(node.a) && new URL(node.a).hostname.replace(/^www\./, "") === node.v[0].toLowerCase();
    return (
      <a key={id} href={node.a} target="_blank" rel="noopener noreferrer" className={mark ? "md-site" : undefined}>
        {nodes(node.v, id)}
      </a>
    );
  });
}

/** `last`: what goes after its last word. */
function block(item: Block, index: number, last: ReactNode) {
  if ("pre" in item) {
    return (
      <pre key={index}>
        <code>{item.pre}</code>
        {last}
      </pre>
    );
  }
  if ("h" in item) {
    const Tag = `h${item.h}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
    return (
      <Tag key={index}>
        {nodes(item.v, String(index))}
        {last}
      </Tag>
    );
  }
  if ("ul" in item) {
    return (
      <ul key={index}>
        {item.ul.map((line, i) => (
          <li key={i}>
            {nodes(line, `${index}-${i}`)}
            {last && i === item.ul.length - 1 ? last : null}
          </li>
        ))}
      </ul>
    );
  }
  if ("ol" in item) {
    return (
      <ol key={index} start={item.start === 1 ? undefined : item.start}>
        {item.ol.map((line, i) => (
          <li key={i}>
            {nodes(line, `${index}-${i}`)}
            {last && i === item.ol.length - 1 ? last : null}
          </li>
        ))}
      </ol>
    );
  }
  if ("hr" in item) return <hr key={index} />;
  if ("table" in item) {
    const { head, align, rows } = item.table;
    return (
      <div key={index} className="md-table">
        <table>
          <thead>
            <tr>
              {head.map((cell, i) => (
                <th key={i} style={{ textAlign: align[i] }}>
                  {nodes(cell, `${index}-h${i}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {head.map((_, i) => (
                  <td key={i} style={{ textAlign: align[i] }}>
                    {nodes(row[i] ?? [], `${index}-${r}-${i}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {last}
      </div>
    );
  }
  if ("q" in item) {
    return (
      <blockquote key={index}>
        {nodes(item.q, String(index))}
        {last}
      </blockquote>
    );
  }
  return (
    <p key={index}>
      {nodes(item.p, String(index))}
      {last}
    </p>
  );
}

/**
 * Markdown as text on the page: an assistant reply, or a file previewed. `caret` is the streaming cursor, kept on the
 * last line; `end` is anything else to put there. `file`: read as a markdown file is, where the lines of a paragraph
 * run together.
 */
export function Markdown({ text, caret = false, end = null, file = false }: { text: string; caret?: boolean; end?: ReactNode; file?: boolean }) {
  const blocks = parseMarkdown(text, { breaks: !file });
  const last = caret ? <span className="caret" aria-hidden /> : end;
  if (!blocks.length) return last;
  return blocks.map((item, index) => block(item, index, index === blocks.length - 1 ? last : null));
}
