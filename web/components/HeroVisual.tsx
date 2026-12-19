"use client";

import dynamic from "next/dynamic";

const HeroGate = dynamic(() => import("./HeroGate"), { ssr: false, loading: () => null });

export function HeroVisual() {
  return (
    <div className="relative h-[300px] w-full sm:h-[380px] lg:h-[520px]">
      {/* Static glow so the space is never empty while WebGL loads. */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 size-[260px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent/10 blur-3xl" aria-hidden />
      <HeroGate />
    </div>
  );
}
