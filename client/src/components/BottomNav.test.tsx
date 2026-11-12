// Which bottom-nav item is current. Teaching Slides' pages (/slides/*) belong to the Generator (README D7); browser
// testing found nothing highlighted on /slides/new.
import { describe, expect, test } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import BottomNav from './BottomNav';

const renderAt = (path: string) => render(<MemoryRouter initialEntries={[path]}><BottomNav /></MemoryRouter>);

describe('BottomNav — current item', () => {
  test.each(['/generator', '/slides/new'])('%s marks Generator as the current page', (path) => {
    renderAt(path);
    expect(screen.getByRole('link', { name: 'Generator' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Coach' })).not.toHaveAttribute('aria-current');
  });

  test('/library/:id marks Library, not Generator', () => {
    renderAt('/library/r1');
    expect(screen.getByRole('link', { name: 'Library' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Generator' })).not.toHaveAttribute('aria-current');
  });
});
