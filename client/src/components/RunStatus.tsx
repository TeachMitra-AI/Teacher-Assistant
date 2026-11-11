import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { waitingMessage } from '../lib/runStatus';

// The waiting state under a submitted prompt. A slow turn is genuinely slow (the server retries rate-limited calls and can
// run continuations), and a frozen line reads as a hang, so a teacher resends and spends a second call from the tightest budget.
// Three shimmering lines rather than a progress bar or percentage: /coach is one non-streaming request, so the client can't
// know progress. The skeleton claims only that content is coming and reserves roughly the answer's space so the thread doesn't jump.
// No spinner; the shimmer is the activity indicator.
// A leaf on purpose: it re-reads the clock every second to switch the waiting message, and this keeps those re-renders off the whole thread.

interface RunStatusProps {
  /** Date.now() at submit. */
  startedAt: number;
  /** Language this turn was submitted with (see LANGUAGES in config.ts); drives the waiting copy below. */
  language: string;
}

export default function RunStatus({ startedAt, language }: RunStatusProps) {
  const { t } = useTranslation();
  const [elapsedMs, setElapsedMs] = useState(() => Date.now() - startedAt);

  useEffect(() => {
    // Re-read the clock rather than accumulating: a backgrounded tab throttles timers, and a counter would drift behind exactly when the wait is longest.
    const id = setInterval(() => setElapsedMs(Date.now() - startedAt), 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  return (
    <div className="run-status">
      {/* Decorative: it stands in for text that doesn't exist yet, so a screen reader has nothing to read. */}
      <div className="run-skeleton" aria-hidden="true">
        <span className="sk-line" />
        <span className="sk-line" />
        <span className="sk-line" />
      </div>

      <div className="run-status-row">
        {/* The message is a live region; it changes twice in a long wait and carries the news. No visible clock is shown. */}
        <span className="run-status-message" role="status" aria-live="polite">
          {t(waitingMessage(elapsedMs), { lng: language })}
        </span>
      </div>
    </div>
  );
}
