import '@testing-library/jest-dom/vitest';
import '@/i18n';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { server } from './msw/server';

// Only what an observed element's watcher actually reads. Typing it this
// narrowly is what keeps the stub below free of casts.
type VisibilityCallback = (entries: { isIntersecting: boolean; target: Element }[]) => void;

// jsdom implements no IntersectionObserver. This one reports its target as
// visible the moment it is observed, which is what a list scrolled to its end
// looks like — so a mounted LoadMore fetches the next page, as in a browser.
class VisibleIntersectionObserver {
  readonly root = null;
  readonly rootMargin = '';
  readonly thresholds: readonly number[] = [];
  private readonly onVisible: VisibilityCallback;

  constructor(callback: VisibilityCallback) {
    this.onVisible = callback;
  }

  observe(target: Element) {
    this.onVisible([{ isIntersecting: true, target }]);
  }

  unobserve() {}

  disconnect() {}

  takeRecords() {
    return [];
  }
}

vi.stubGlobal('IntersectionObserver', VisibleIntersectionObserver);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

afterAll(() => server.close());
