import { useLayoutEffect } from "react";

/** Sync `--loopa-vh` to the live visual viewport height (mobile URL bar, rotation). */
export function bindVisualViewportHeight() {
  const root = document.documentElement;

  const sync = () => {
    const vv = window.visualViewport;
    const h = vv ? vv.height : window.innerHeight;
    root.style.setProperty("--loopa-vh", `${h}px`);
  };

  sync();
  window.addEventListener("resize", sync);
  window.addEventListener("orientationchange", sync);
  window.visualViewport?.addEventListener("resize", sync);
  window.visualViewport?.addEventListener("scroll", sync);

  return () => {
    window.removeEventListener("resize", sync);
    window.removeEventListener("orientationchange", sync);
    window.visualViewport?.removeEventListener("resize", sync);
    window.visualViewport?.removeEventListener("scroll", sync);
  };
}

export function useVisualViewportHeight() {
  useLayoutEffect(() => bindVisualViewportHeight(), []);
}