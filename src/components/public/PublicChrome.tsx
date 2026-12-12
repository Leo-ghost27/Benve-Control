import Link from "next/link";
import { loadRibbon } from "@/lib/public/news";
import { RibbonClient } from "@/components/public/RibbonClient";

export async function NewsRibbon() {
  const items = await loadRibbon();
  return <RibbonClient items={items} />;
}

export function PublicHeader() {
  const link = "text-sm text-mute transition-colors hover:text-paper";
  return (
    <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-6">
      <Link href="/" className="font-display text-lg font-bold tracking-tight">Benve Control</Link>
      <nav aria-label="Main" className="flex flex-wrap items-center gap-5">
        <Link href="/pricing" className={link}>Pricing</Link>
        <Link href="/news" className={link}>Updates</Link>
        <Link href="/contact" className={link}>Contact</Link>
        <Link href="/login" className="rounded-md border border-line px-4 py-2 text-sm font-medium text-paper hover:border-signal">Log in</Link>
      </nav>
    </header>
  );
}

export function PublicFooter() {
  const link = "text-mute transition-colors hover:text-paper";
  return (
    <footer className="mt-20 border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 text-sm sm:flex-row sm:items-center sm:justify-between">
        <p className="text-mute">Benve Control. Software to organise internal-control work. It does not provide audit, legal or regulatory advice, and it does not guarantee any compliance or audit outcome.</p>
        <nav aria-label="Footer" className="flex flex-wrap gap-5">
          <Link href="/contact" className={link}>Contact</Link>
          <Link href="/news" className={link}>Updates</Link>
          <Link href="/privacy" className={link}>Privacy</Link>
          <Link href="/terms" className={link}>Terms</Link>
        </nav>
      </div>
    </footer>
  );
}

export function PublicShell({ children, withRibbon = true }: { children: React.ReactNode; withRibbon?: boolean }) {
  return (
    <div className="min-h-screen bg-ink text-paper">
      {withRibbon && <NewsRibbon />}
      <PublicHeader />
      <main id="main">{children}</main>
      <PublicFooter />
    </div>
  );
}
