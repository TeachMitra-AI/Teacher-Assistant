// Words printed on the exam-paper letterhead (components/ExamHeader.tsx), in the resource's own language. Display only:
// stored grade/subject/content stay English, because the answer-key split and AI assist parse them. Kept apart from
// i18n.ts, which follows one global language while this follows each document.
// The translations are a first draft, not reviewed by a native speaker of each language.
import { GRADES, SUBJECTS } from '../config';

const ENGLISH = {
  class: 'Class',
  subject: 'Subject',
  date: 'Date',
  teacher: 'Teacher',
  time: 'Time',
  maxMarks: 'Maximum Marks',
  name: 'Name',
  rollNo: 'Roll No.',
  generalInstructions: 'General Instructions',
};

type Labels = typeof ENGLISH;

interface Translation {
  labels: Labels;
  prePrimary: string;
  subjects: Record<string, string>;
}

// English and Hinglish have no entry: they print the English words and the stored values unchanged.
const TRANSLATIONS: Record<string, Translation> = {
  hi: {
    labels: {
      class: 'कक्षा', subject: 'विषय', date: 'दिनांक', teacher: 'शिक्षक', time: 'समय',
      maxMarks: 'अधिकतम अंक', name: 'नाम', rollNo: 'अनुक्रमांक', generalInstructions: 'सामान्य निर्देश',
    },
    prePrimary: 'पूर्व-प्राथमिक',
    subjects: {
      Mathematics: 'गणित', Science: 'विज्ञान', English: 'अंग्रेज़ी', Hindi: 'हिंदी',
      'Social Studies': 'सामाजिक अध्ययन', Languages: 'भाषाएँ', General: 'सामान्य',
    },
  },
  bn: {
    labels: {
      class: 'শ্রেণি', subject: 'বিষয়', date: 'তারিখ', teacher: 'শিক্ষক', time: 'সময়',
      maxMarks: 'পূর্ণমান', name: 'নাম', rollNo: 'রোল নং', generalInstructions: 'সাধারণ নির্দেশাবলী',
    },
    prePrimary: 'প্রাক-প্রাথমিক',
    subjects: {
      Mathematics: 'গণিত', Science: 'বিজ্ঞান', English: 'ইংরেজি', Hindi: 'হিন্দি',
      'Social Studies': 'সমাজবিজ্ঞান', Languages: 'ভাষা', General: 'সাধারণ',
    },
  },
  te: {
    labels: {
      class: 'తరగతి', subject: 'విషయం', date: 'తేదీ', teacher: 'ఉపాధ్యాయులు', time: 'సమయం',
      maxMarks: 'గరిష్ఠ మార్కులు', name: 'పేరు', rollNo: 'రోల్ నం.', generalInstructions: 'సాధారణ సూచనలు',
    },
    prePrimary: 'పూర్వ ప్రాథమిక',
    subjects: {
      Mathematics: 'గణితం', Science: 'సైన్స్', English: 'ఇంగ్లీష్', Hindi: 'హిందీ',
      'Social Studies': 'సాంఘిక శాస్త్రం', Languages: 'భాషలు', General: 'సాధారణం',
    },
  },
  mr: {
    labels: {
      class: 'इयत्ता', subject: 'विषय', date: 'दिनांक', teacher: 'शिक्षक', time: 'वेळ',
      maxMarks: 'एकूण गुण', name: 'नाव', rollNo: 'हजेरी क्र.', generalInstructions: 'सामान्य सूचना',
    },
    prePrimary: 'पूर्व-प्राथमिक',
    subjects: {
      Mathematics: 'गणित', Science: 'विज्ञान', English: 'इंग्रजी', Hindi: 'हिंदी',
      'Social Studies': 'सामाजिक शास्त्र', Languages: 'भाषा', General: 'सामान्य',
    },
  },
  ta: {
    labels: {
      class: 'வகுப்பு', subject: 'பாடம்', date: 'தேதி', teacher: 'ஆசிரியர்', time: 'நேரம்',
      maxMarks: 'அதிகபட்ச மதிப்பெண்கள்', name: 'பெயர்', rollNo: 'வரிசை எண்', generalInstructions: 'பொது அறிவுறுத்தல்கள்',
    },
    prePrimary: 'முன்-தொடக்கநிலை',
    subjects: {
      Mathematics: 'கணிதம்', Science: 'அறிவியல்', English: 'ஆங்கிலம்', Hindi: 'இந்தி',
      'Social Studies': 'சமூக அறிவியல்', Languages: 'மொழிகள்', General: 'பொது',
    },
  },
  gu: {
    labels: {
      class: 'ધોરણ', subject: 'વિષય', date: 'તારીખ', teacher: 'શિક્ષક', time: 'સમય',
      maxMarks: 'કુલ ગુણ', name: 'નામ', rollNo: 'રોલ નં.', generalInstructions: 'સામાન્ય સૂચનાઓ',
    },
    prePrimary: 'પૂર્વ-પ્રાથમિક',
    subjects: {
      Mathematics: 'ગણિત', Science: 'વિજ્ઞાન', English: 'અંગ્રેજી', Hindi: 'હિન્દી',
      'Social Studies': 'સામાજિક વિજ્ઞાન', Languages: 'ભાષાઓ', General: 'સામાન્ય',
    },
  },
  kn: {
    labels: {
      class: 'ತರಗತಿ', subject: 'ವಿಷಯ', date: 'ದಿನಾಂಕ', teacher: 'ಶಿಕ್ಷಕರು', time: 'ಸಮಯ',
      maxMarks: 'ಗರಿಷ್ಠ ಅಂಕಗಳು', name: 'ಹೆಸರು', rollNo: 'ರೋಲ್ ನಂ.', generalInstructions: 'ಸಾಮಾನ್ಯ ಸೂಚನೆಗಳು',
    },
    prePrimary: 'ಪೂರ್ವ ಪ್ರಾಥಮಿಕ',
    subjects: {
      Mathematics: 'ಗಣಿತ', Science: 'ವಿಜ್ಞಾನ', English: 'ಇಂಗ್ಲಿಷ್', Hindi: 'ಹಿಂದಿ',
      'Social Studies': 'ಸಮಾಜ ವಿಜ್ಞಾನ', Languages: 'ಭಾಷೆಗಳು', General: 'ಸಾಮಾನ್ಯ',
    },
  },
  or: {
    labels: {
      class: 'ଶ୍ରେଣୀ', subject: 'ବିଷୟ', date: 'ତାରିଖ', teacher: 'ଶିକ୍ଷକ', time: 'ସମୟ',
      maxMarks: 'ସର୍ବାଧିକ ନମ୍ବର', name: 'ନାମ', rollNo: 'ରୋଲ୍ ନଂ.', generalInstructions: 'ସାଧାରଣ ନିର୍ଦ୍ଦେଶାବଳୀ',
    },
    prePrimary: 'ପ୍ରାକ୍-ପ୍ରାଥମିକ',
    subjects: {
      Mathematics: 'ଗଣିତ', Science: 'ବିଜ୍ଞାନ', English: 'ଇଂରାଜୀ', Hindi: 'ହିନ୍ଦୀ',
      'Social Studies': 'ସାମାଜିକ ବିଜ୍ଞାନ', Languages: 'ଭାଷା', General: 'ସାଧାରଣ',
    },
  },
};

/** The letterhead's words for `language`, plus the preset grade/subject values translated. Anything else prints as typed. */
export function examHeaderText(language: string | undefined, grade?: string, subject?: string) {
  // hasOwnProperty: `language` and `subject` are free strings, so "constructor" must not find an inherited member.
  const has = (record: object, key: string) => Object.prototype.hasOwnProperty.call(record, key);
  const translation = language && has(TRANSLATIONS, language) ? TRANSLATIONS[language] : undefined;
  if (!translation) return { labels: ENGLISH, grade, subject };

  const { labels, prePrimary, subjects } = translation;
  return {
    labels,
    grade: grade && GRADES.includes(grade)
      ? (grade === 'Pre-Primary' ? prePrimary : grade.replace('Class', labels.class))
      : grade,
    subject: subject && SUBJECTS.includes(subject) ? subjects[subject] : subject,
  };
}
