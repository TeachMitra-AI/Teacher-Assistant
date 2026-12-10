import { describe, expect, test } from 'vitest';
import { GRADES, LANGUAGES, SUBJECTS } from '../config';
import { examHeaderText } from './examHeaderLabels';

const UNTRANSLATED = ['en', 'hinglish'];
const english = examHeaderText('en').labels;

describe('examHeaderText', () => {
  test.each(LANGUAGES.map((l) => l.value).filter((code) => !UNTRANSLATED.includes(code)))(
    '%s translates every label and every preset grade and subject',
    (code) => {
      const { labels } = examHeaderText(code);
      expect(Object.keys(labels)).toEqual(Object.keys(english));
      for (const key of Object.keys(english) as (keyof typeof english)[]) {
        expect(labels[key]).toBeTruthy();
        expect(labels[key]).not.toBe(english[key]);
      }
      for (const grade of GRADES) {
        const shown = examHeaderText(code, grade).grade;
        expect(shown).toBeTruthy();
        expect(shown).not.toBe(grade);
      }
      for (const subject of SUBJECTS) {
        const shown = examHeaderText(code, undefined, subject).subject;
        expect(shown).toBeTruthy();
        expect(shown).not.toBe(subject);
      }
    },
  );

  test('keeps the class number', () => {
    expect(examHeaderText('hi', 'Class 10').grade).toBe('कक्षा 10');
  });

  test.each([...UNTRANSLATED, 'xx', 'constructor', '', undefined])('%s prints English and the stored values', (code) => {
    expect(examHeaderText(code, 'Class 1', 'Science')).toEqual({ labels: english, grade: 'Class 1', subject: 'Science' });
  });

  test('prints a typed grade or subject as it is', () => {
    const shown = examHeaderText('hi', 'Class 3-5', 'constructor');
    expect(shown.grade).toBe('Class 3-5');
    expect(shown.subject).toBe('constructor');
  });
});
