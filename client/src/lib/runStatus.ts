// Copy and timing for the waiting state under a submitted prompt (components/RunStatus.tsx). Pure: the component owns the
// ticking and passes elapsed time in, so thresholds are testable. The message names no stage ("Thinking…", "Writing…"):
// /coach is one non-streaming request, so the client learns nothing between send and receive, and the only true fact is
// how long we've waited. For the same reason there's no percentage bar, only a skeleton.

const STILL_WORKING_MS = 10_000;
const TAKING_LONGER_MS = 25_000;

// Which i18n key to show while waiting (see i18n.ts for the copy, per language). The first key is the
// one the app has always shown by default, so a fast answer looks unchanged.
export function waitingMessage(elapsedMs: number): string {
  if (elapsedMs >= TAKING_LONGER_MS) return 'waitingLonger';
  if (elapsedMs >= STILL_WORKING_MS) return 'waitingStillWorking';
  return 'waitingDefault';
}
