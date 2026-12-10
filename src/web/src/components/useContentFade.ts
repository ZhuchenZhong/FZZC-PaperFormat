import { useEffect, useRef, type RefObject } from "react";

/** Short feedback for frequent content changes, with no movement or delayed input. */
export function useContentFade<T extends HTMLElement>(
  ref: RefObject<T | null>,
  value: string,
) {
  const previous = useRef(value);
  const animation = useRef<Animation | null>(null);
  useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    const element = ref.current;
    if (!element) return;
    const opacity =
      animation.current?.playState === "running"
        ? getComputedStyle(element).opacity
        : "0.55";
    animation.current?.cancel();
    animation.current = element.animate([{ opacity }, { opacity: 1 }], {
      duration: 130,
      easing: "ease-out",
    });
  }, [ref, value]);
  useEffect(() => () => animation.current?.cancel(), []);
}
