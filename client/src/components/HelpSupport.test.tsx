import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { HelpSupportProvider, useHelpSupport } from './HelpSupport';
import { createSupportTicket, uploadSupportTicketScreenshots } from '../lib/support';
import { downscaleImage } from '../lib/imageDownscale';

const { showSpy } = vi.hoisted(() => ({ showSpy: vi.fn() }));

vi.mock('../auth', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('./Toast', () => ({ useToast: () => ({ show: showSpy }) }));
vi.mock('../lib/support', () => ({
  createSupportTicket: vi.fn(),
  captureAutoContext: vi.fn(),
  uploadSupportTicketScreenshots: vi.fn(),
}));
vi.mock('../lib/imageDownscale', () => ({ downscaleImage: vi.fn((file: File) => Promise.resolve(file)) }));

let objectUrlCounter = 0;
Object.defineProperty(URL, 'createObjectURL', {
  value: vi.fn(() => `blob:screenshot-preview-${objectUrlCounter++}`),
  configurable: true,
  writable: true,
});
Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true, writable: true });

afterEach(() => {
  cleanup();
  vi.mocked(createSupportTicket).mockReset();
  vi.mocked(uploadSupportTicketScreenshots).mockReset();
  vi.mocked(downscaleImage).mockClear();
  showSpy.mockClear();
});

function Opener() {
  const { openMenu } = useHelpSupport();
  return (
    <button type="button" onClick={openMenu}>
      open help
    </button>
  );
}

describe('Help & Support dialog visibility', () => {
  it('is inert while closed, so none of its buttons can be focused or read', () => {
    const { container } = render(
      <HelpSupportProvider>
        <Opener />
      </HelpSupportProvider>,
    );
    const overlay = container.querySelector('.help-overlay')!;
    expect(overlay).toHaveAttribute('inert');
    expect(overlay).toHaveAttribute('aria-hidden', 'true');
  });

  it('is interactive once opened', () => {
    const { container, getByRole } = render(
      <HelpSupportProvider>
        <Opener />
      </HelpSupportProvider>,
    );
    fireEvent.click(getByRole('button', { name: 'open help' }));
    const overlay = container.querySelector('.help-overlay')!;
    expect(overlay).not.toHaveAttribute('inert');
    expect(overlay).toHaveAttribute('aria-hidden', 'false');
  });
});

describe('Send Feedback', () => {
  function openFeedback() {
    const utils = render(
      <HelpSupportProvider>
        <Opener />
      </HelpSupportProvider>,
    );
    fireEvent.click(utils.getByRole('button', { name: 'open help' }));
    fireEvent.click(utils.getByRole('button', { name: /^Send Feedback/ }));
    return utils;
  }

  it('has no "(optional)" label and starts the counter at 0', () => {
    const { getByText, queryByText } = openFeedback();
    expect(getByText(/Anything you.d like to add\?/)).toBeTruthy();
    expect(queryByText(/optional/i)).toBeNull();
    expect(getByText('0 / 1000')).toBeTruthy();
  });

  it('keeps Send feedback disabled until both a category and text are present', () => {
    const { getByRole, getByLabelText } = openFeedback();
    const submit = getByRole('button', { name: 'Send feedback' });
    expect(submit).toBeDisabled();

    fireEvent.click(getByRole('button', { name: 'Feature request' }));
    expect(submit).toBeDisabled();

    const textarea = getByLabelText(/Anything you.d like to add\?/);
    fireEvent.change(textarea, { target: { value: 'Add dark mode' } });
    expect(submit).not.toBeDisabled();

    fireEvent.change(textarea, { target: { value: '   ' } });
    expect(submit).toBeDisabled();
  });

  it.each(['Feature request', 'Suggestion', 'General feedback', 'Something else'])(
    'requires text for the %s category too',
    (categoryLabel) => {
      const { getByRole, getByLabelText } = openFeedback();
      fireEvent.click(getByRole('button', { name: categoryLabel }));
      const submit = getByRole('button', { name: 'Send feedback' });
      expect(submit).toBeDisabled();

      fireEvent.change(getByLabelText(/Anything you.d like to add\?/), { target: { value: 'Some detail' } });
      expect(submit).not.toBeDisabled();
    },
  );

  it('updates the character counter as text is typed', () => {
    const { getByLabelText, getByText } = openFeedback();
    fireEvent.change(getByLabelText(/Anything you.d like to add\?/), { target: { value: 'hello' } });
    expect(getByText('5 / 1000')).toBeTruthy();
  });
});

describe('Report a Bug — screenshot attachment', () => {
  function openBugReport() {
    const utils = render(
      <HelpSupportProvider>
        <Opener />
      </HelpSupportProvider>,
    );
    fireEvent.click(utils.getByRole('button', { name: 'open help' }));
    fireEvent.click(utils.getByRole('button', { name: /^Report a Bug/ }));
    fireEvent.click(utils.getByRole('button', { name: 'App crashed' }));
    fireEvent.change(utils.getByLabelText('Describe what happened'), { target: { value: 'It closed unexpectedly.' } });
    return utils;
  }

  function pngFile(name = 'shot.png') {
    return new File(['fake-bytes'], name, { type: 'image/png' });
  }

  function pngFiles(count: number) {
    return Array.from({ length: count }, (_, i) => pngFile(`shot${i}.png`));
  }

  it('shows a thumbnail preview once a screenshot is picked, and Remove clears it', () => {
    const { getByLabelText, getByRole, queryByRole, getAllByAltText } = openBugReport();

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files: [pngFile()] } });
    expect(getAllByAltText('Selected screenshot preview')).toHaveLength(1);
    expect(queryByRole('button', { name: 'Attach screenshot' })).toBeTruthy();

    fireEvent.click(getByRole('button', { name: 'Remove screenshot 1' }));
    expect(getByRole('button', { name: 'Attach screenshot' })).toBeTruthy();
  });

  it('rejects an unsupported file type client-side, without attaching it', () => {
    const { getByLabelText, getByText, queryByAltText } = openBugReport();
    const textFile = new File(['not an image'], 'notes.txt', { type: 'text/plain' });

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files: [textFile] } });

    expect(getByText(/wasn.t added/)).toBeTruthy();
    expect(queryByAltText('Selected screenshot preview')).toBeNull();
  });

  it('attaching up to 10 shows all 10 thumbnails and hides the Attach control', () => {
    const { getByLabelText, getAllByAltText, queryByRole } = openBugReport();

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files: pngFiles(10) } });

    expect(getAllByAltText('Selected screenshot preview')).toHaveLength(10);
    expect(queryByRole('button', { name: 'Attach screenshot' })).toBeNull();
  });

  it('picking 11 at once keeps the first 10 and reports the rest in one message', () => {
    const { getByLabelText, getAllByAltText, getByText } = openBugReport();

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files: pngFiles(11) } });

    expect(getAllByAltText('Selected screenshot preview')).toHaveLength(10);
    expect(getByText(/Only up to 10 screenshots can be attached/)).toBeTruthy();
  });

  it('removing one of several leaves the rest attached', () => {
    const { getByLabelText, getAllByAltText, getByRole } = openBugReport();

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files: pngFiles(3) } });
    expect(getAllByAltText('Selected screenshot preview')).toHaveLength(3);

    fireEvent.click(getByRole('button', { name: 'Remove screenshot 2' }));
    expect(getAllByAltText('Selected screenshot preview')).toHaveLength(2);
  });

  it('submitting with no screenshot never uploads any', async () => {
    vi.mocked(createSupportTicket).mockResolvedValueOnce({ id: 'abc123', status: 'open' });
    const { getByRole } = openBugReport();

    fireEvent.click(getByRole('button', { name: 'Send report' }));

    await waitFor(() => expect(createSupportTicket).toHaveBeenCalled());
    expect(uploadSupportTicketScreenshots).not.toHaveBeenCalled();
  });

  it('attaching then removing before submit sends no screenshot call', async () => {
    vi.mocked(createSupportTicket).mockResolvedValueOnce({ id: 'abc123', status: 'open' });
    const { getByLabelText, getByRole } = openBugReport();

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files: [pngFile()] } });
    fireEvent.click(getByRole('button', { name: 'Remove screenshot 1' }));
    fireEvent.click(getByRole('button', { name: 'Send report' }));

    await waitFor(() => expect(createSupportTicket).toHaveBeenCalled());
    expect(uploadSupportTicketScreenshots).not.toHaveBeenCalled();
  });

  it('submitting with several screenshots creates the ticket, then downscales and uploads all of them in one call', async () => {
    vi.mocked(createSupportTicket).mockResolvedValueOnce({ id: 'abc123', status: 'open' });
    vi.mocked(uploadSupportTicketScreenshots).mockResolvedValueOnce(undefined);
    const { getByLabelText, getByRole, getByText } = openBugReport();
    const files = pngFiles(3);

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files } });
    fireEvent.click(getByRole('button', { name: 'Send report' }));

    await waitFor(() => expect(uploadSupportTicketScreenshots).toHaveBeenCalledWith('abc123', files));
    files.forEach((file) => expect(downscaleImage).toHaveBeenCalledWith(file));
    await waitFor(() => expect(getByText(/we.ve got it/i)).toBeTruthy());
  });

  it('a failing screenshot batch upload still shows the ticket-success view, with a warning toast', async () => {
    vi.mocked(createSupportTicket).mockResolvedValueOnce({ id: 'abc123', status: 'open' });
    vi.mocked(uploadSupportTicketScreenshots).mockRejectedValueOnce(new Error('network blip'));
    const { getByLabelText, getByRole, getByText } = openBugReport();

    fireEvent.change(getByLabelText('Attach screenshot'), { target: { files: [pngFile()] } });
    fireEvent.click(getByRole('button', { name: 'Send report' }));

    await waitFor(() => expect(getByText(/we.ve got it/i)).toBeTruthy());
    expect(showSpy).toHaveBeenCalledWith(expect.stringMatching(/screenshots/i), 'error');
  });
});
