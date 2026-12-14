// Legacy-fallback behaviour. STRUCTURED_QUESTIONS_ENABLED is forced off with an explicit `vi.mock('../config')` instead of
// relying on the ambient env: vitest reads the same `client/.env` as the dev server, so a developer with the flag on saw this
// suite fail for reasons unrelated to the app. Forcing it (as GeneratorPage.structured.test.tsx forces it true) makes the suite
// deterministic.
import { describe, expect, test, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import GeneratorPage from './GeneratorPage';
import * as resourcesLib from '../lib/resources';
import * as configLib from '../config';

vi.mock('../components/TopBar', () => ({ default: () => null }));

vi.mock('../config', async (importOriginal) => {
  const actual = await importOriginal<typeof configLib>();
  return { ...actual, STRUCTURED_QUESTIONS_ENABLED: false, SOURCE_GENERATION_ENABLED: false, SLIDES_ENABLED: false };
});

vi.mock('../auth', () => ({
  useAuth: () => ({
    user: {
      id: 'u1', name: 'Demo Teacher', email: 't@example.com', role: 'teacher',
      school: { id: 's1', name: 'Test School', code: 'TS01' },
      preferences: { onboarding: { dismissedTips: ['generator-intro'] }, examPaperDefaults: {} },
    },
  }),
}));

const showToast = vi.fn();
vi.mock('../components/Toast', () => ({ useToast: () => ({ show: showToast }) }));

vi.mock('../lib/resources', async (importOriginal) => {
  const actual = await importOriginal<typeof resourcesLib>();
  return { ...actual, generateAssessment: vi.fn(), createResource: vi.fn() };
});

const mockedResources = vi.mocked(resourcesLib);

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/generator']}>
      <GeneratorPage preferences={{} as never} />
    </MemoryRouter>
  );
}

async function fillAndGenerate(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Topic (required)'), 'Fractions');
  await user.click(screen.getByRole('button', { name: /generate/i }));
}

beforeEach(() => {
  showToast.mockClear();
});

describe('GeneratorPage — legacy fallback (STRUCTURED_QUESTIONS_ENABLED off)', () => {
  test('with SLIDES_ENABLED off, there is no Teaching Slides switch (flag on: GeneratorPage.slides.test.tsx)', () => {
    renderPage();
    expect(screen.queryByRole('link', { name: /teaching slides/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'What to create' })).not.toBeInTheDocument();
  });

  test('with SOURCE_GENERATION_ENABLED off, there is no textbook page picker', () => {
    renderPage();
    expect(screen.queryByText('From textbook page (optional)')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /add textbook pages/i })).not.toBeInTheDocument();
  });

  test('a plain generate result with no `structured` field renders the markdown textarea/preview, unchanged', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({ content: '# Quiz: Fractions\n\n1. Q?', requestId: 'r1' });
    renderPage();

    await fillAndGenerate(user);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Preview' })).toBeInTheDocument());

    await user.click(screen.getByRole('tab', { name: /edit/i }));
    expect(screen.getByLabelText('Generated content')).toBeInTheDocument();
    // No structured question cards rendered.
    expect(screen.queryByLabelText('New question type')).not.toBeInTheDocument();
  });

  test('a `structured` field is present but the flag is off — still renders the legacy editor', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({
      content: '# Quiz\n\n1. Q?',
      structured: JSON.stringify({ schemaVersion: 2, instructions: 'Go.', questions: [{ type: 'mcq', text: 'Q?', options: ['A', 'B', 'C', 'D'], correctOptionIndex: 0 }] }),
      requestId: 'r1',
    });
    renderPage();

    await fillAndGenerate(user);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Preview' })).toBeInTheDocument());
    await user.click(screen.getByRole('tab', { name: /edit/i }));
    expect(screen.getByLabelText('Generated content')).toBeInTheDocument();
    expect(screen.queryByLabelText('New question type')).not.toBeInTheDocument();
  });

  test('save sends `content` and a flat (non-structured) `structured` config blob, matching pre-existing behavior', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({ content: '# Quiz\n\n1. Q?', requestId: 'r1' });
    mockedResources.createResource.mockResolvedValue({ id: 'saved1' } as never);
    renderPage();

    await fillAndGenerate(user);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Preview' })).toBeInTheDocument());
    await user.type(screen.getByLabelText('Assessment title'), 'My Quiz');
    await user.click(screen.getByRole('button', { name: /save to library/i }));

    await waitFor(() => expect(mockedResources.createResource).toHaveBeenCalled());
    const call = mockedResources.createResource.mock.calls[0][0];
    expect(call.content).toBe('# Quiz\n\n1. Q?');
    expect(JSON.parse(call.structured!)).not.toHaveProperty('schemaVersion');
  });

  test('the loading text names the format readably, not by its internal code', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockReturnValue(new Promise(() => {}));
    renderPage();

    await user.click(screen.getByRole('radio', { name: /exit ticket/i }));
    await fillAndGenerate(user);

    expect(screen.getByText('Generating your exit ticket…')).toBeInTheDocument();
  });

  test('regenerating after editing the markdown asks for confirmation (legacy dirty-check unaffected)', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({ content: '# Quiz\n\n1. Q?', requestId: 'r1' });
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    renderPage();

    await fillAndGenerate(user);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Preview' })).toBeInTheDocument());
    await user.click(screen.getByRole('tab', { name: /edit/i }));
    await user.type(screen.getByLabelText('Generated content'), '!');

    await user.click(screen.getByRole('button', { name: /regenerate/i }));
    expect(confirmSpy).toHaveBeenCalled();
    confirmSpy.mockRestore();
  });
});

describe('GeneratorPage — Exit Ticket has a fixed question count', () => {
  const countField = () => screen.getByRole('spinbutton');

  async function setCount(user: ReturnType<typeof userEvent.setup>, value: string) {
    await user.clear(countField());
    await user.type(countField(), value);
  }

  test('locks the field at 3, and restores the previous count on switching back', async () => {
    const user = userEvent.setup();
    renderPage();
    await setCount(user, '30');

    await user.click(screen.getByRole('radio', { name: /exit ticket/i }));
    expect(countField()).toBeDisabled();
    expect(countField()).toHaveValue(3);
    expect(screen.getByText('Questions (fixed at 3)')).toBeInTheDocument();

    for (const name of [/quiz/i, /worksheet/i, /homework/i]) {
      await user.click(screen.getByRole('radio', { name }));
      expect(countField()).toBeEnabled();
      expect(countField()).toHaveValue(30);
    }
  });

  test('requests and saves 3 questions whatever the count was', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({ content: '# Exit Ticket\n\n1. Q?', requestId: 'r1' });
    mockedResources.createResource.mockResolvedValue({ id: 'saved1' } as never);
    renderPage();
    await setCount(user, '30');
    await user.click(screen.getByRole('radio', { name: /exit ticket/i }));

    await fillAndGenerate(user);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Preview' })).toBeInTheDocument());
    expect(mockedResources.generateAssessment.mock.lastCall![0].questionCount).toBe(3);

    await user.click(screen.getByRole('button', { name: /save to library/i }));
    await waitFor(() => expect(mockedResources.createResource).toHaveBeenCalled());
    expect(JSON.parse(mockedResources.createResource.mock.lastCall![0].structured!).questionCount).toBe(3);
  });
});

// A teacher can tick more than one specific question type via a dropdown checklist, instead of only one or "Mixed".
describe('GeneratorPage — question type multi-select dropdown (issue #95)', () => {
  function openQuestionTypeDropdown(user: ReturnType<typeof userEvent.setup>) {
    return user.click(screen.getByRole('button', { name: 'Question type' }));
  }

  test('the default single selection is still sent as a bare value, matching pre-existing behavior', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({ content: '# Quiz\n\n1. Q?', requestId: 'r1' });
    renderPage();

    expect(screen.getByRole('button', { name: 'Question type' })).toHaveTextContent('Multiple Choice');
    await fillAndGenerate(user);
    await waitFor(() => expect(mockedResources.generateAssessment).toHaveBeenCalled());
    expect(mockedResources.generateAssessment.mock.calls[0][0].questionType).toBe('mcq');
  });

  test('ticking a second type sends both as an array, and the closed button summarizes both', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({ content: '# Quiz\n\n1. Q?', requestId: 'r1' });
    renderPage();

    await openQuestionTypeDropdown(user);
    await user.click(screen.getByRole('checkbox', { name: 'True / False' }));
    expect(screen.getByRole('button', { name: 'Question type' })).toHaveTextContent('Multiple Choice, True / False');

    await fillAndGenerate(user);
    await waitFor(() => expect(mockedResources.generateAssessment).toHaveBeenCalled());
    expect(mockedResources.generateAssessment.mock.calls[0][0].questionType).toEqual(['mcq', 'true_false']);
  });

  test('ticking "Mixed" disables every other row in the checklist', async () => {
    const user = userEvent.setup();
    renderPage();

    await openQuestionTypeDropdown(user);
    await user.click(screen.getByRole('checkbox', { name: 'Mixed' }));
    expect(screen.getByRole('checkbox', { name: 'Multiple Choice' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'True / False' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Mixed' })).not.toBeDisabled();
  });

  test('a disabled row cannot be ticked while "Mixed" is active', async () => {
    const user = userEvent.setup();
    renderPage();

    await openQuestionTypeDropdown(user);
    await user.click(screen.getByRole('checkbox', { name: 'Mixed' }));
    await user.click(screen.getByRole('checkbox', { name: 'Short Answer (SAQ)' })); // disabled — no-op
    expect(screen.getByRole('checkbox', { name: 'Mixed' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Short Answer (SAQ)' })).not.toBeChecked();
  });

  test('turning "Mixed" back off starts a fresh, empty selection', async () => {
    const user = userEvent.setup();
    mockedResources.generateAssessment.mockResolvedValue({ content: '# Quiz\n\n1. Q?', requestId: 'r1' });
    renderPage();

    await openQuestionTypeDropdown(user);
    await user.click(screen.getByRole('checkbox', { name: 'Mixed' }));
    await user.click(screen.getByRole('checkbox', { name: 'Mixed' })); // toggling it off clears the selection
    expect(screen.getByRole('button', { name: /generate/i })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'Short Answer (SAQ)' }));
    await fillAndGenerate(user);

    await waitFor(() => expect(mockedResources.generateAssessment).toHaveBeenCalled());
    expect(mockedResources.generateAssessment.mock.calls[0][0].questionType).toBe('short_answer');
  });

  test('deselecting the only selected type disables Generate until one is picked again', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText('Topic (required)'), 'Fractions');
    await openQuestionTypeDropdown(user);

    // "Multiple Choice" is the default single selection — untick it.
    await user.click(screen.getByRole('checkbox', { name: 'Multiple Choice' }));
    expect(screen.getByRole('button', { name: /generate/i })).toBeDisabled();

    await user.click(screen.getByRole('checkbox', { name: 'True / False' }));
    expect(screen.getByRole('button', { name: /generate/i })).not.toBeDisabled();
  });

  test('clicking outside closes the checklist popover', async () => {
    const user = userEvent.setup();
    renderPage();

    await openQuestionTypeDropdown(user);
    expect(screen.getByRole('checkbox', { name: 'True / False' })).toBeInTheDocument();

    await user.click(screen.getByLabelText('Topic (required)'));
    expect(screen.queryByRole('checkbox', { name: 'True / False' })).not.toBeInTheDocument();
  });
});
