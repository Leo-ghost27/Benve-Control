import { CATEGORY_LABELS, safeHref, type PublicNewsArticle } from "@/lib/public/news";

/** Plain-text body rendering: paragraphs only, no HTML is ever interpreted. */
export function NewsArticleView({ item }: { item: PublicNewsArticle }) {
  const href = safeHref(item.link_url);
  return (
    <article>
      <p className="text-xs text-mute">{CATEGORY_LABELS[item.category] ?? item.category}{item.published_at ? <> · <time dateTime={item.published_at}>{new Date(item.published_at).toLocaleDateString("en-GB", { year: "numeric", month: "long", day: "numeric" })}</time></> : null}{item.author_name ? ` · ${item.author_name}` : ""}</p>
      <h1 className="mt-2 font-display text-3xl font-bold tracking-tight">{item.title}</h1>
      <p className="mt-3 text-lg text-mute">{item.summary}</p>
      <div className="mt-6 space-y-4 text-paper/90">
        {item.body.split(/\n{2,}/).map((para, i) => <p key={i} className="whitespace-pre-wrap">{para}</p>)}
      </div>
      {href && <p className="mt-6"><a href={href} className="text-signal underline" {...(href.startsWith("https://") ? { rel: "noopener noreferrer", target: "_blank" } : {})}>{item.link_label ?? "Read more"}</a></p>}
    </article>
  );
}
