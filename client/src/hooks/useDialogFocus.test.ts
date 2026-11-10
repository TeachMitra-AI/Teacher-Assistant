import { describe, expect, it } from 'vitest';
import { version } from 'react';
import { inertWhen } from './useDialogFocus';

describe('inertWhen', () => {
  it('adds nothing when the element should be interactive', () => {
    expect(inertWhen(false)).toEqual({});
  });

  it("uses the attribute form this project's React major renders (string on 18, boolean from 19)", () => {
    const major = Number.parseInt(version, 10);
    expect(inertWhen(true)).toEqual({ inert: major >= 19 ? true : '' });
  });
});
