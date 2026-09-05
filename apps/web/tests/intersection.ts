// jsdom implements no IntersectionObserver, and an infinite list's sentinel is
// the only thing in this app that reads one. What a test needs from a stub is
// therefore a posture rather than a default: a list scrolled to its end, where
// every sentinel reports visible and the list pages until `links.next` is null,
// or a list sitting at its top, where nothing pages on its own.
//
// Reporting visible unconditionally — which this stub used to do — makes those
// two states indistinguishable, because every infinite list then exhausts
// itself. A test meaning to prove a row was *found* by a search proves only that
// paging reached it: with 120 accounts and nothing typed at all, the owner
// picker loads all five pages and the last row renders anyway. Spec 0021 keeps
// reaching a row by typing and reaching it by scrolling as separate criteria,
// so the harness has to be able to tell them apart.

type VisibilityEntry = { isIntersecting: boolean; target: Element };

type VisibilityCallback = (entries: VisibilityEntry[]) => void;

// Every list starts scrolled to its end, because most tests are about what a
// list holds rather than about how it got there.
let listsAreScrolledToTheirEnd = true;

/**
 * Pins every infinite list at its top for the rest of this test: no sentinel
 * reports visible, so nothing pages on its own and only a search or an explicit
 * "Load more" advances the list.
 *
 * A test asserting that a row was reached by *searching* MUST call this. Left
 * free to page, the list reaches every row unaided and the assertion measures
 * nothing. Call it before rendering — a sentinel already observed has already
 * been answered.
 */
export function pinListsToTop() {
  listsAreScrolledToTheirEnd = false;
}

export function resetListScrollPosition() {
  listsAreScrolledToTheirEnd = true;
}

export class StubIntersectionObserver {
  readonly root = null;
  readonly rootMargin = '';
  readonly thresholds: readonly number[] = [];
  private readonly onVisible: VisibilityCallback;

  constructor(callback: VisibilityCallback) {
    this.onVisible = callback;
  }

  observe(target: Element) {
    if (listsAreScrolledToTheirEnd) {
      this.onVisible([{ isIntersecting: true, target }]);
    }
  }

  unobserve() {}

  disconnect() {}

  takeRecords(): VisibilityEntry[] {
    return [];
  }
}
