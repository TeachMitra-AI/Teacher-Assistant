// Teaching Slides, Slice 1: a saved deck opens in the existing viewer (its server-rendered Markdown), labelled Slides,
// without the Edit button: the Markdown workspace can't edit a deck, and the server rejects a text-only save of one.
import { describe, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import ResourceView from './ResourceView';
import * as resourcesLib from '../lib/resources';

vi.mock('../components/TopBar', () => ({ default: () => null }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: vi.fn() }) }));

vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, getResource: vi.fn(), deleteResource: vi.fn() };
});

const mockedResources = vi.mocked(resourcesLib);

function renderView(type: string) {
  mockedResources.getResource.mockResolvedValueOnce({
    id: 'r1', type, title: 'Photosynthesis', grade: 'Class 7', subject: 'Science', language: 'en',
    content: '# Photosynthesis\n\n## 1. Inputs\n\n- Sunlight', structured: null, sourceQueryId: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  } as never);
  return render(
    <MemoryRouter initialEntries={['/library/r1']}>
      <Routes>
        <Route path="/library/:id" element={<ResourceView preferences={{} as never} />} />
      </Routes>
    </MemoryRouter>
  );
}

describe('ResourceView — resource types', () => {
  test('a slide deck shows its content and type, with no Edit button', async () => {
    renderView('slides');
    // The server-rendered Markdown is shown as-is (it has its own '# Photosynthesis' heading too).
    expect(await screen.findByText('Sunlight')).toBeInTheDocument();
    expect(screen.getByText('Slides')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /delete/i })).toBeInTheDocument();
  });

  test('other resources keep their Edit button', async () => {
    renderView('lesson_plan');
    expect(await screen.findByRole('button', { name: /edit/i })).toBeInTheDocument();
  });

  test('an unknown type renders with the General Resource label instead of crashing', async () => {
    renderView('something_new');
    expect(await screen.findByText('General Resource')).toBeInTheDocument();
  });
});
