export * from "./ui-core";
import { DiagramImage, MediaImage } from "./ui-core";
import Markdown from "react-markdown";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import { memo, useContext, useMemo } from "react";
import { protectCurrency } from "./note-links";
import { ChineseWord, chineseSegments } from "./ChineseReader";
import { useChineseDictionary, type ChineseDictionary } from "./chinese-dictionary";
import { ReadingMark, readingGlossary, rehypeReadingAnnotations } from "./ReadingAnnotations";
import type { PassageAnnotation } from "./reading-anchors";
import { TermGlossary } from "./term-glossary";
const noAnnotations: PassageAnnotation[] = [];
// Decode explicit vocabulary in prose even with help off, so the note stays readable.
// Links, code and rendered math retain their original behavior.
function readingAid({ enabled = false, dictionary }: { enabled?: boolean; dictionary?: ChineseDictionary } = {}) {
  return (tree: any) => {
    function visit(node: any) {
      // Glossary marks run first and keep their text whole.
      const skip = ["a", "code", "pre", "math", "svg"].includes(node.tagName) ||
        node.properties?.dataReadingAnnotation !== undefined ||
        (node.properties?.className || []).some?.((c: string) => c.startsWith("katex"));
      if (!node.children || skip) return;
      node.children = node.children.flatMap((child: any) => {
        if (child.type !== "text" || !/\p{Script=Han}/u.test(child.value)) {
          visit(child);
          return [child];
        }
        return chineseSegments(child.value, dictionary).map((part) => enabled && part.reading ? {
          type: "element", tagName: "span",
          properties: { dataChineseText: part.text, dataReading: part.reading,
            dataMeaning: part.meaning, dataReadingSource: part.source },
          children: [{ type: "text", value: part.text }],
        } : { type: "text", value: part.text });
      });
    }
    visit(tree);
  };
}
export function Rich({ text, image, hotspot, chineseReading = false, readingTerms = false, glossary: shared, annotations = noAnnotations }: {
  text: string;
  image?: string;
  // A diagram label's marker on the image, as fractions of its width and height.
  hotspot?: { x: number; y: number };
  chineseReading?: boolean;
  readingTerms?: boolean;
  // A glossary from the whole document, for text rendered one section at a time.
  glossary?: Map<string, string>;
  annotations?: PassageAnnotation[];
}) {
  const dictionary = useChineseDictionary(chineseReading);
  const own = useMemo(() => readingTerms && !shared ? readingGlossary(text) : new Map<string, string>(), [readingTerms, shared, text]);
  const glossary = shared ?? own;
  const terms = useContext(TermGlossary);
  return (
    <div className="rich">
      <Markdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[
          rehypeKatex,
          [rehypeReadingAnnotations, { glossary, annotations, terms: readingTerms ? terms : undefined }],
          [readingAid, { enabled: chineseReading, dictionary }],
        ]}
        components={{
          span: ({ node, children, ...props }) => {
            const data = node?.properties;
            const term = typeof data?.dataTerm === "string" ? terms?.get(data.dataTerm) : undefined;
            if (term) return <ChineseWord part={{ text: String(children), reading: "", source: "term", term }} />;
            if (typeof data?.dataReadingAnnotation === "string")
              return <ReadingMark text={String(children)} detail={data.dataReadingAnnotation} />;
            return typeof data?.dataReading === "string" ? (
              <ChineseWord dictionary={dictionary} part={{ text: String(data.dataChineseText), reading: data.dataReading,
                meaning: typeof data.dataMeaning === "string" ? data.dataMeaning : undefined,
                source: data.dataReadingSource === "annotation" ? "annotation" : data.dataReadingSource === "dictionary" ? "dictionary" : "automatic" }} />
            ) : <span {...props}>{children}</span>;
          },
          img: ({ src, alt }) => (
            <span className="warning small">
              External image omitted: {alt || src}. Add an image attachment to
              keep it local.
            </span>
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target={href?.startsWith("#") ? undefined : "_blank"}
              rel="noreferrer"
            >
              {children}
            </a>
          ),
        }}
      >
        {protectCurrency(text)}
      </Markdown>
      {image && hotspot ? (
        <DiagramImage value={image} markers={[hotspot]} active={0} alt="Diagram with the part to name marked" />
      ) : image && (
        <MediaImage
          className="card-image"
          value={image}
          alt="Study card attachment"
        />
      )}
    </div>
  );
}
// Answer choices, table cells and steps: the same Markdown and math as Rich, but
// inline, so `$x^2$` renders inside a label or button without paragraph breaks.
export const RichInline = memo(function RichInline({ text }: { text: string }) {
  // Common one-line choices have no Markdown syntax. Keep whitespace,
  // formatting characters and possible ordered-list starts on the parser path.
  if (text.trimEnd() === text && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,;:?!'’%+()°/×−–-]*$/u.test(text) &&
      !/^\d+[.)](?: |$)/.test(text)) return <>{text}</>;
  return (
    <Markdown
      remarkPlugins={[remarkMath]}
      rehypePlugins={[rehypeKatex]}
      components={{
        p: ({ children }) => <>{children}</>,
        img: () => null,
      }}
    >
      {protectCurrency(text)}
    </Markdown>
  );
});
