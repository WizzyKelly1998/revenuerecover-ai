"use client";

import * as React from "react";
import dynamic from "next/dynamic";

const Scene = dynamic(() => import("./recovery-scene"), { ssr: false, loading: () => null });

function supportsWebGL(): boolean {
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * Loads the 3D scene only when: the browser can render WebGL, the hero is on screen, and the
 * user has not asked for reduced motion (then a static, still-attractive poster is shown).
 */
export function HeroCanvas({ className }: { className?: string }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [ready, setReady] = React.useState(false);
  const [visible, setVisible] = React.useState(true);
  const [reduced, setReduced] = React.useState(false);
  const [webgl, setWebgl] = React.useState(true);

  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    setWebgl(supportsWebGL());
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        const on = entries.some((e) => e.isIntersecting);
        if (on) setReady(true);
        setVisible(on);
      },
      { rootMargin: "120px" },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      mq.removeEventListener("change", onChange);
    };
  }, []);

  return (
    <div ref={ref} className={className} aria-hidden>
      {ready && webgl ? <Scene reduced={reduced} paused={!visible} /> : <Poster />}
    </div>
  );
}

function Poster() {
  return (
    <div className="relative h-full w-full">
      <div className="absolute left-1/2 top-1/2 h-64 w-64 -translate-x-1/2 -translate-y-1/2 rounded-full bg-signal/30 blur-3xl" />
      <div className="absolute left-1/2 top-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2 rounded-full bg-gradient-to-br from-signal to-cyan opacity-80 blur-sm" />
    </div>
  );
}
