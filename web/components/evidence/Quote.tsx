import clsx from "clsx";

/**
 * A quoted source sentence, set in the serif so it reads like a document.
 * Highlights `phrase` only when it is an exact substring of `quote`.
 */
export function Quote({ quote, phrase, className, as = "blockquote" }: { quote: string; phrase?: string; className?: string; as?: "blockquote" | "p" }) {
  const Tag = as;
  const i = phrase ? quote.indexOf(phrase) : -1;
  return (
    <Tag className={clsx("quote", className)}>
      <span aria-hidden className="mr-0.5 text-ink-2">“</span>
      {i >= 0 ? (
        <>
          {quote.slice(0, i)}
          <mark className="bg-thread-wash px-0.5 text-ink [box-decoration-break:clone]">{phrase}</mark>
          {quote.slice(i + phrase!.length)}
        </>
      ) : (
        quote
      )}
      <span aria-hidden className="ml-0.5 text-ink-2">”</span>
    </Tag>
  );
}
