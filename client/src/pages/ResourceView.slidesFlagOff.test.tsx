// Teaching Slides with VITE_SLIDES_ENABLED off: a saved deck still opens in the deck viewer, but Duplicate isn't
// offered, because creating a deck is server-gated and would only answer 503. The flag is forced off rather than read
// from the ambient env, so a developer's local client/.env can't change the result (as in GeneratorPage.test.tsx).
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ResourceView from './ResourceView';
import { ApiError } from '../api';
import * as resourcesLib from '../lib/resources';
import * as cacheLib from '../lib/slidesOfflineCache';

vi.mock('../auth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
// Slice 5b: with the feature off the offline deck copy is neither written nor read.
vi.mock('../lib/slidesOfflineCache', () => ({
  saveDeckCopy: vi.fn(async () => {}),
  getDeckCopy: vi.fn(async () => null),
  removeDeckCopy: vi.fn(async () => {}),
  clearDeckCopies: vi.fn(async () => {}),
}));
vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../config', async (importOriginal) => ({ ...(await importOriginal<typeof import('../config')>()), SLIDES_ENABLED: false }));
vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, getResource: vi.fn(), deleteResource: vi.fn() };
});

const DECK = {
  version: 1,
  theme: 'classic_cream',
  aspect: '16:9',
  meta: { grade: 'Class 7', subject: 'Science', language: 'en', topic: 'Photosynthesis', source: 'topic' },
  slides: [{ id: 's_01', layout: 'title', title: 'Photosynthesis' }],
};

describe('ResourceView — slides flag off', () => {
  test('a saved deck still opens in the viewer, without Duplicate or Edit', async () => {
    vi.mocked(resourcesLib.getResource).mockResolvedValueOnce({
      id: 'r1', type: 'slides', title: 'Plants deck', grade: 'Class 7', subject: 'Science', language: 'en',
      content: '', structured: JSON.stringify(DECK), sourceQueryId: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never);
    render(
      <MemoryRouter initialEntries={['/library/r1']}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
        </Routes>
      </MemoryRouter>
    );

    expect(await screen.findByRole('region', { name: 'Slide 1 of 1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /duplicate/i })).not.toBeInTheDocument();
    // The deck editor's route doesn't exist with the flag off (App.tsx), so Edit isn't offered either.
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    // Slice 5a: Present is hidden with the feature off too, matching Edit and Duplicate.
    expect(screen.queryByRole('button', { name: /present/i })).not.toBeInTheDocument();
    // Slice 5b: Save as PDF too, and no offline copy is kept.
    expect(screen.queryByRole('button', { name: /save as pdf/i })).not.toBeInTheDocument();
    expect(cacheLib.saveDeckCopy).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /delete/i })).toBeInTheDocument();
  });

  test('with no network, no offline copy is looked up', async () => {
    vi.mocked(resourcesLib.getResource).mockRejectedValueOnce(new ApiError('Network error', 0));
    render(
      <MemoryRouter initialEntries={['/library/r1']}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText('Could not load this resource.')).toBeInTheDocument();
    expect(cacheLib.getDeckCopy).not.toHaveBeenCalled();
  });

  // Slice 4b: "Make slides from this" opens /slides/new, which doesn't exist with the flag off.
  test('a lesson plan has no "Make slides from this"', async () => {
    vi.mocked(resourcesLib.getResource).mockResolvedValueOnce({
      id: 'p1', type: 'lesson_plan', title: 'Plants plan', grade: 'Class 7', subject: 'Science', language: 'en',
      content: '# Plants', structured: null, sourceQueryId: null,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    } as never);
    render(
      <MemoryRouter initialEntries={['/library/p1']}>
        <Routes>
          <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByRole('heading', { name: 'Plants plan' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /make slides/i })).not.toBeInTheDocument();
  });
});
