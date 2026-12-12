"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CATEGORY_LABELS, type RibbonItem } from "@/lib/public/news";

/**
 * Product-updates ribbon. It shows one published update at a time. It only moves by itself if the visitor has not asked
 * for reduced motion, and the visitor can always pause, play, or step through the items. While moving it is not announced
 * to screen readers, so it cannot interrupt them.
 */
export function RibbonClient({ items }: { items: RibbonItem[] }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const many = items.length > 1;

  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPlaying(many && !reduce);
  }, [many]);
  useEffect(() => {
    if (!playing || !many) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % items.length), 8000);
    return () => clearInterval(t);
  }, [playing, many, items.length]);

  if (items.length === 0) return null;
  const item = items[Math.min(index, items.length - 1)];
  const btn = "rounded border border-line px-2 py-0.5 text-xs text-paper hover:border-signal focus:outline-none focus-visible:ring-2 focus-visible:ring-signal";
  return (
    <section aria-label="Product updates" className="border-b border-line bg-panel">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-6 py-2 text-sm">
        <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.15em] text-signal">Update</span>
        <p className="min-w-0 flex-1 truncate" aria-live={playing ? "off" : "polite"}>
          <span className="mr-2 text-xs text-mute">{CATEGORY_LABELS[item.category] ?? item.category}</span>
          <Link href={`/news/${item.slug}`} className="text-paper underline decoration-line underline-offset-2 hover:decoration-signal">{item.title}</Link>
        </p>
        {many && (
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="Update controls">
            <button type="button" className={btn} onClick={() => setIndex((index - 1 + items.length) % items.length)} aria-label="Previous update">‹</button>
            <span className="px-1 text-xs text-mute" aria-hidden="true">{index + 1}/{items.length}</span>
            <button type="button" className={btn} onClick={() => setIndex((index + 1) % items.length)} aria-label="Next update">›</button>
            <button type="button" className={btn} onClick={() => setPlaying((p) => !p)} aria-pressed={playing} aria-label={playing ? "Pause automatic rotation" : "Start automatic rotation"}>{playing ? "Pause" : "Play"}</button>
          </div>
        )}
        <Link href="/news" className="shrink-0 text-xs text-signal hover:underline">All updates</Link>
      </div>
    </section>
  );
}
