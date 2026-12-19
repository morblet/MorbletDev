import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-6xl px-4 py-24 sm:px-6">
      <p className="font-mono text-sm text-accent">404</p>
      <h1 className="pc-display mt-2 text-5xl">This page doesn&apos;t exist.</h1>
      <p className="mt-3 text-muted">Got here from a link someone sent? Read the address bar slowly.</p>
      <Link href="/" className="mt-6 inline-flex h-10 items-center pc-bars rounded-[var(--radius-ctl)] bg-accent px-4 text-sm font-semibold text-accent-ink hover:bg-accent-strong">
        Go to Morblet
      </Link>
    </div>
  );
}
