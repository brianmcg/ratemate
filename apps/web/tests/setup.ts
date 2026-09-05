import '@testing-library/jest-dom/vitest';
import '@/i18n';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';
import { resetListScrollPosition, StubIntersectionObserver } from './intersection';
import { server } from './msw/server';

vi.stubGlobal('IntersectionObserver', StubIntersectionObserver);

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));

afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetListScrollPosition();
});

afterAll(() => server.close());
