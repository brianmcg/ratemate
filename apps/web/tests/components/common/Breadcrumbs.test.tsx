import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import Breadcrumbs from '@/components/common/Breadcrumbs';

describe('Breadcrumbs', () => {
  it('renders nothing when there are no items', () => {
    const { container } = render(
      <MemoryRouter>
        <Breadcrumbs items={[]} />
      </MemoryRouter>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('shows a single, non-linked crumb when there is only one item', () => {
    render(
      <MemoryRouter>
        <Breadcrumbs items={[{ key: '/dashboard', label: 'Dashboard', href: '/dashboard' }]} />
      </MemoryRouter>,
    );

    const crumb = screen.getByText('Dashboard');
    expect(crumb.closest('a')).toBeNull();
  });

  it('links every crumb except the last', () => {
    render(
      <MemoryRouter>
        <Breadcrumbs
          items={[
            { key: '/admin', label: 'Admin', href: '/admin' },
            { key: '/admin/hotels', label: 'Hotels', href: '/admin/hotels' },
          ]}
        />
      </MemoryRouter>,
    );

    const adminCrumb = screen.getByRole('link', { name: 'Admin' });
    expect(adminCrumb).toHaveAttribute('href', '/admin');

    const hotelsCrumb = screen.getByText('Hotels');
    expect(hotelsCrumb.closest('a')).toBeNull();
  });
});
