import { examHeaderText } from '../lib/examHeaderLabels';
import type { ExamPaperMeta } from '../types';

// The exam-paper letterhead, laid out like a real school paper (CBSE/State-Board convention): centred school name and title,
// a Class/Subject row, a Time/Maximum-Marks row, Student Name / Roll No. lines and a "General Instructions" block, closed
// by a strong rule. Deterministic teacher input only (ExamPaperMeta), never AI text, rendered above the question body in
// both preview and print so ExamHeaderEditor's settings are exactly what prints.
// Subject/Class/Maximum Marks always get a fill-in line (core to an exam paper); Date/Time appear only when toggled on, and
// a toggled-on empty one prints a blank line to fill by hand.
export default function ExamHeader({
  meta, fallbackTitle, subject, grade, language,
}: {
  meta: ExamPaperMeta;
  fallbackTitle: string;
  subject?: string;
  grade?: string;
  language?: string;
}) {
  const blank = '____________';
  const text = examHeaderText(language, grade, subject);
  const { labels } = text;

  return (
    <header className="exam-header">
      {meta.schoolName && <div className="exam-header-school">{meta.schoolName}</div>}
      <div className="exam-header-name">{meta.examName || fallbackTitle}</div>

      <div className="exam-header-rows">
        <div className="exam-header-row">
          <span><b>{labels.class}:</b> {text.grade || blank}</span>
          <span className="exam-header-right"><b>{labels.subject}:</b> {text.subject || blank}</span>
        </div>
        {(meta.showDate || meta.teacherName) && (
          <div className="exam-header-row">
            {meta.showDate && <span><b>{labels.date}:</b> {meta.date || blank}</span>}
            {meta.teacherName && <span className="exam-header-right"><b>{labels.teacher}:</b> {meta.teacherName}</span>}
          </div>
        )}
        <div className="exam-header-row">
          {meta.showTime && <span><b>{labels.time}:</b> {meta.time || blank}</span>}
          <span className="exam-header-right"><b>{labels.maxMarks}:</b> {meta.maxMarks || blank}</span>
        </div>
        <div className="exam-header-row exam-header-student">
          <span>{labels.name}: ________________________________</span>
          <span className="exam-header-right">{labels.rollNo}: ______________</span>
        </div>
      </div>

      {meta.customInstructions && (
        <p className="exam-header-instructions"><b>{labels.generalInstructions}:</b> {meta.customInstructions}</p>
      )}
    </header>
  );
}
