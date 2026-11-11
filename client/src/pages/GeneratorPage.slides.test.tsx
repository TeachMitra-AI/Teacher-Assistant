// Teaching Slides entry point on the Generator (README D7: a top-level choice, not a nav tab). A separate file because
// SLIDES_ENABLED is a top-level const read once when config.ts loads; forcing it true belongs in this file's hoisted
// `vi.mock('../config')`. The flag-off case (no switch) is in GeneratorPage.test.tsx.
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import GeneratorPage from './GeneratorPage';
import * as configLib from '../config';

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../auth', () => ({
  useAuth: () => ({
    user: {
      id: 'u1', name: 'Demo Teacher', email: 't@example.com', role: 'teacher',
      school: { id: 's1', name: 'Test School', code: 'TS01' },
      preferences: { onboarding: { dismissedTips: ['generator-intro'] }, examPaperDefaults: {} },
    },
  }),
}));
vi.mock('../config', async (importOriginal) => {
  const actual = await importOriginal<typeof configLib>();
  return { ...actual, SLIDES_ENABLED: true, STRUCTURED_QUESTIONS_ENABLED: false, SOURCE_GENERATION_ENABLED: false };
});

describe('GeneratorPage — Teaching Slides switch (SLIDES_ENABLED on)', () => {
  test('marks Quiz & Worksheet as current and links to /slides/new', async () => {
    render(
      <MemoryRouter initialEntries={['/generator']}>
        <Routes>
          <Route path="/generator" element={<GeneratorPage preferences={{} as never} />} />
          <Route path="/slides/new" element={<p>Slides page</p>} />
        </Routes>
      </MemoryRouter>
    );

    const nav = screen.getByRole('navigation', { name: 'What to create' });
    expect(nav).toHaveTextContent('Quiz & Worksheet');
    expect(screen.getByText('Quiz & Worksheet').closest('[aria-current="page"]')).not.toBeNull();

    await userEvent.click(screen.getByRole('link', { name: /teaching slides/i }));
    expect(await screen.findByText('Slides page')).toBeInTheDocument();
  });
});
