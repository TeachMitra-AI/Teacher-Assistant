// Teaching Slides, Slice 1: the resource-type metadata must tolerate `slides` and unknown types, while the Save
// picker / Library filter list stays unchanged until the slides UI ships behind VITE_SLIDES_ENABLED.
import { describe, expect, test } from 'vitest';
import { RESOURCE_TYPES, RESOURCE_TYPE_META, resourceTypeMeta } from '../config';

describe('resourceTypeMeta', () => {
  test('returns the entry for a known type, including slides', () => {
    expect(resourceTypeMeta('lesson_plan')).toBe(RESOURCE_TYPE_META.lesson_plan);
    expect(resourceTypeMeta('slides').label).toBe('Slides');
  });

  test('falls back to General Resource for a type this build does not know', () => {
    expect(resourceTypeMeta('something_new')).toBe(RESOURCE_TYPE_META.general);
    expect(resourceTypeMeta('')).toBe(RESOURCE_TYPE_META.general);
    // Not fooled by Object.prototype keys.
    expect(resourceTypeMeta('toString')).toBe(RESOURCE_TYPE_META.general);
  });

  test('slides is not yet offered in the Save picker or Library filters', () => {
    expect(RESOURCE_TYPES).toEqual(['lesson_plan', 'classroom_activity', 'assessment', 'explanation', 'general']);
  });
});
