import type { CodeListing } from "./study-sheet";

/**
 * SG5 code listing: read-only text with a visible language label and line numbers. It is a plain
 * `pre`, so it is never parsed, highlighted or run, and it scrolls inside its own box (focusable,
 * so the keyboard can scroll it) instead of widening the page.
 */
export function CodeBlock({ id, code }: { id: string; code: CodeListing }) {
  const lines = code.text.replace(/\r\n?/g, "\n").replace(/\s+$/, "").split("\n");
  return (
    <div className="guide-code">
      <p className="guide-code-lang small">
        <span className="sr-only">Language: </span>
        {code.language}
      </p>
      <pre tabIndex={0} role="region" aria-label={`Code for ${id}, ${code.language}`} translate="no">
        <code>
          {lines.map((l, i) => (
            <span key={i} className="guide-code-line">
              {l}
              {"\n"}
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}
