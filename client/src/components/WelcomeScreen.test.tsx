// The welcome greeting and festival highlight come from the server's IST clock (GET /calendar/today), never the device
// clock. `api` is mocked to play the server; the device clock is faked separately to prove it has no say.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import WelcomeScreen from './WelcomeScreen';
import { api } from '../api';

vi.mock('../api', async (importOriginal) => ({ ...(await importOriginal<typeof import('../api')>()), api: vi.fn() }));
vi.mock('./OnboardingIntro', () => ({ default: () => null }));

const mockedApi = vi.mocked(api);

function serverSays(month: number, day: number, hour = 9) {
  mockedApi.mockResolvedValue({ timezone: 'Asia/Kolkata', year: 2026, month, day, hour, minute: 0 });
}

function deviceSays(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

function renderScreen() {
  return render(
    <WelcomeScreen name="Asha" isAdmin={false} isSuperAdmin={false} showIntro={false} onDismissIntro={vi.fn()} onPickAction={vi.fn()} onNavigate={vi.fn()} />,
  );
}

beforeEach(() => {
  mockedApi.mockReset(); // braces: a returned function would be run by Vitest as a teardown hook
});
afterEach(() => vi.useRealTimers());

describe('WelcomeScreen festival greeting uses the server date', () => {
  test('server says 8 Nov: Diwali shows, even though the device says 7 Nov', async () => {
    serverSays(11, 8);
    deviceSays('2026-11-07T10:00:00');
    renderScreen();
    expect(await screen.findByText('Happy Diwali! 🪔')).toBeTruthy();
    expect(mockedApi).toHaveBeenCalledWith('/calendar/today');
  });

  test('server says 7 Nov: no Diwali, even though the device was changed to 8 Nov', async () => {
    serverSays(11, 7);
    deviceSays('2026-11-08T10:00:00');
    renderScreen();
    expect(await screen.findByText('Good morning, Asha 👋')).toBeTruthy();
    expect(screen.queryByText('Happy Diwali! 🪔')).toBeNull();
    expect(screen.queryByText(/Diwali/)).toBeNull();
  });

  test('the greeting period follows the server hour, not the device hour', async () => {
    serverSays(11, 7, 20);
    deviceSays('2026-11-07T06:00:00');
    renderScreen();
    expect(await screen.findByText('Good evening, Asha 👋')).toBeTruthy();
  });

  test('no festival or greeting is shown until the server answers, or if it fails', async () => {
    deviceSays('2026-11-08T10:00:00');
    mockedApi.mockImplementation(async () => {
      throw new Error('offline');
    });
    renderScreen();
    await waitFor(() => expect(mockedApi).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0)); // let the rejected request settle
    expect(screen.queryByText(/Diwali/)).toBeNull();
    expect(screen.queryByText(/Asha/)).toBeNull();
  });
});
