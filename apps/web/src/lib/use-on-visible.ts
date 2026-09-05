import { useEffect, type RefObject } from 'react';

// Calls back when the referenced element scrolls into view, which is what asks
// an infinite list for its next page. An IntersectionObserver rather than a
// scroll handler: it fires once per crossing instead of on every frame.
//
// `active` is what stops it — pass false while a fetch is in flight or when
// there is no next page, or reaching the end would ask again on every render.
export function useOnVisible(
  ref: RefObject<Element | null>,
  active: boolean,
  onVisible: () => void,
) {
  useEffect(() => {
    const node = ref.current;

    if (!node || !active) {
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onVisible();
      }
    });

    observer.observe(node);

    return () => observer.disconnect();
  }, [ref, active, onVisible]);
}
