import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Sun,
  Moon,
  Menu,
  X,
  Sparkles,
  ChevronDown,
  GraduationCap,
  MessageCircleQuestion,
  Languages,
  ClipboardCheck,
  Library,
  Check,
  Plus,
  Mic,
  ArrowUp,
  Search,
  PanelLeft,
  Smartphone,
  Play,
} from 'lucide-react';
import { usePreferences } from '../hooks/usePreferences';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { useJsonLd } from '../hooks/useJsonLd';
import AuthModal from '../components/AuthModal';
import type { Mode } from '../components/AuthForm';
import { FooterSeoColumns } from '../components/PublicSiteChrome';
import { SocialLinks } from '../components/SocialLinks';
import { AnnouncementBar } from '../components/AnnouncementBar';
import { ANNOUNCEMENT_BAR_ENABLED } from '../announcements';
import { ProductShot } from '../components/ProductShot';
import { HomeTour } from '../components/HomeTour';
import { buildHomeGraph } from '../seo/schema';
import { ABOUT_PAGE, TOOL_PAGES } from '../seo/pages';
import { aiLessonPlanGenerator } from '../seo/content/aiLessonPlanGenerator';
import { aiWorksheetGenerator } from '../seo/content/aiWorksheetGenerator';
import { aiQuizGenerator } from '../seo/content/aiQuizGenerator';
import { aiTeachingAssistantIndianLanguages } from '../seo/content/aiTeachingAssistantIndianLanguages';
import { guideAiLessonPlanning } from '../seo/content/guideAiLessonPlanning';

// Public marketing landing page at "/" for signed-out visitors (App.tsx's logged-out routes); signed-in visitors get CoachPage.
// Every capability, language and classroom type named here is checked against config.ts, the server prompts and the page
// components, with no invented stats, pricing, testimonials, user counts or unverified claims.
// The hero preview mocks the real Coach layout (see pages/CoachPage.tsx, components/Sidebar) and is interactive: clicking a
// Recent item switches the illustrative exchange, and typing your own question gets a canned "sign in to try it for real"
// reply instead of a fabricated AI answer. Every scripted exchange is hand-written and factually correct (static page, no live API capture).

const SITE_URL = 'https://www.sarastech.co.in/';
// Title kept under ~60 characters so Google shows it whole (the old 90+ char one was truncated). Leads with the brand
// (people search "SarasTech" / "Saras Tech") and the head term it can honestly compete on.
const HOME_TITLE = 'SarasTech — AI Teaching Assistant for Teachers in India';
const HOME_DESCRIPTION =
  'SarasTech is an AI teaching assistant for Indian teachers: get lesson plans, worksheets and quizzes with answer keys, in English or your regional language.';

const NAV_LINKS = [
  { href: '#why-sarastech', label: 'Why SarasTech' },
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How It Works' },
  { href: '#faq', label: 'FAQ' },
];

const FEATURES = [
  {
    icon: MessageCircleQuestion,
    title: 'AI Classroom Coach',
    description:
      'Ask about a tricky concept, a behaviour issue or an activity idea and get grade- and subject-specific guidance instantly, powered by Google Gemini.',
  },
  {
    icon: Languages,
    title: 'Multilingual Answers',
    description:
      'Get coaching in English, Hindi, Bengali, Telugu, Marathi, Tamil, Gujarati, Kannada, Odia, or Hinglish, whichever your classroom speaks.',
    // Language names exactly as the product's own language menu shows them.
    chips: ['English', 'हिंदी', 'বাংলা', 'తెలుగు', 'मराठी', 'தமிழ்', '+4 more'],
    links: [{ label: 'Hindi & Indian languages', to: aiTeachingAssistantIndianLanguages.path }],
  },
  {
    icon: ClipboardCheck,
    title: 'Lesson Plans, Worksheets & Quizzes',
    description:
      'Generate lesson plans, structured quizzes and worksheets by grade, subject, topic, and difficulty, complete with an answer key, ready to print.',
    // The Generator's own format options.
    chips: ['Quiz', 'Worksheet', 'Exit ticket', 'Homework'],
    links: [
      { label: 'Lesson plans', to: aiLessonPlanGenerator.path },
      { label: 'Worksheets', to: aiWorksheetGenerator.path },
      { label: 'Quizzes', to: aiQuizGenerator.path },
    ],
  },
  {
    icon: Library,
    title: 'Teaching Resource Library',
    description:
      'Save any AI answer, lesson plan, or worksheet to your personal library, edit it anytime, and export a classroom-ready PDF.',
    chips: ['Save', 'Edit', 'Export PDF'],
  },
];

const STEPS = [
  {
    title: 'Ask or choose a task',
    description: 'On the Coach screen, type a classroom question or pick a ready-made task like a lesson plan, activity, or assessment.',
  },
  {
    title: 'Get an instant AI answer',
    description: 'Receive grade- and subject-specific guidance or a ready-to-use teaching resource, in your language.',
  },
  {
    title: 'Save, edit, and use it',
    description: 'Save it to your Library, refine it in the built-in Workspace editor, then print or export it as a PDF for your classroom.',
  },
];

const CLASSROOM_FACTS = [
  'Guidance for the realities of Indian schools: foundational literacy and numeracy (FLN), teaching aids made from everyday local materials, and printable resources you can edit to match your school’s format.',
  'Built for how classrooms actually run here: single-teacher, multi-grade, and mixed-ability setups, not just one-grade-one-teacher classrooms.',
  'Coaching and generated resources work in English plus 9 Indian languages and Hinglish, so language isn’t a barrier to getting help.',
];

type PreviewMessage = { role: 'user' | 'ai'; text: string };
// `short` is the label on the phone switcher (the sidebar is hidden there); `chips` are the class/subject tags real Coach answers
// show above the reply; `lang` marks non-English text for screen readers.
type PreviewScenario = { id: string; title: string; short: string; chips?: string[]; lang?: string; messages: PreviewMessage[] };

// Sample exchanges for the hero preview's "Recent" list. Most are illustrative, not live captures, but each answer is factually
// correct. The Hindi one is excerpted word for word from a real Coach answer (public/product/coach-hi-*.png).
const PREVIEW_SCENARIOS: PreviewScenario[] = [
  {
    id: 'photosynthesis',
    title: 'Explain photosynthesis to Grade 5',
    short: 'Science',
    chips: ['Class 3-5', 'Science'],
    messages: [
      { role: 'user', text: 'How do I explain photosynthesis to my Grade 5 class?' },
      {
        role: 'ai',
        text: 'Think of a leaf as a tiny kitchen: sunlight is the stove, water from the roots and carbon dioxide from the air are the ingredients, and chlorophyll, which makes leaves green, does the cooking. The result is sugar for the plant to grow on, and oxygen released for us to breathe.',
      },
    ],
  },
  {
    id: 'fractions',
    title: 'Grade 4 fractions worksheet',
    short: 'Worksheet',
    chips: ['Class 3-5', 'Mathematics'],
    messages: [
      { role: 'user', text: 'Can you put together a short worksheet on adding fractions for Grade 4?' },
      {
        role: 'ai',
        text: 'Here’s a 6-question starter, easiest to hardest: like denominators first (e.g. 1/4 + 2/4), then unlike (1/3 + 1/6), ending on one word problem about sharing a chocolate bar. A full worksheet with an answer key is ready to generate once you sign in.',
      },
    ],
  },
  {
    id: 'monsoon',
    title: 'Classroom activity for monsoon season',
    short: 'Activity',
    messages: [
      { role: 'user', text: 'Suggest a hands-on classroom activity about the monsoon.' },
      {
        role: 'ai',
        text: 'Try a simple rain-gauge activity: mark a clear jar in centimetres, place it outside, and have students log daily readings on a class chart, then discuss which day had the most rainfall and why.',
      },
    ],
  },
  {
    id: 'water-cycle-hi',
    title: 'कक्षा 5 को जल चक्र कैसे समझाऊँ?',
    short: 'हिन्दी',
    chips: ['Class 3-5', 'Science'],
    lang: 'hi',
    messages: [
      { role: 'user', text: 'मैं कक्षा 5 को जल चक्र कैसे समझाऊँ?' },
      {
        role: 'ai',
        text: 'कक्षा 5 के छात्रों को जल चक्र समझाना एक महत्वपूर्ण वैज्ञानिक अवधारणा है। यह मार्गदर्शन आपको इस विषय को प्रभावी ढंग से पढ़ाने में मदद करेगा। शिक्षण रणनीति 1: विस्तृत स्पष्टीकरण और चरण-दर-चरण उदाहरण। एक कहानी सुनाने के तरीके का उपयोग करें, जिसमें पानी की एक बूंद की यात्रा का वर्णन हो।',
      },
    ],
  },
];

const FAQ_CATEGORIES = [
  {
    id: 'getting-started',
    label: 'Getting Started',
    items: [
      {
        question: 'What is SarasTech?',
        answer:
          'SarasTech, also known as SarasTech AI (and sometimes written Saras Tech), is an AI teaching assistant for teachers in India. It combines an AI classroom coach with a worksheet, quiz, and question-paper generator, plus a personal library and editor for the resources you keep.',
      },
      {
        question: 'How do I sign up?',
        answer:
          'Choose Register and create a teacher account with your email and a password, or with Google. If you forget your password, you can reset it by email.',
      },
      {
        question: 'Is there a SarasTech Android app?',
        answer: 'An Android app is coming soon. You can use SarasTech in your browser today.',
      },
    ],
  },
  {
    id: 'features',
    label: 'Features & Teaching Tools',
    items: [
      {
        question: 'What can SarasTech do for me as a teacher?',
        answer:
          'Ask any classroom question and get instant, grade- and subject-specific coaching, generate lesson plans, worksheets, and quizzes with an answer key, and save everything to your own teaching library.',
      },
      {
        question: 'Can I edit what SarasTech generates?',
        answer:
          'Yes. Every saved lesson plan, worksheet, or quiz opens in a built-in editor, so you can refine it before printing or exporting it as a PDF.',
      },
      {
        question: 'Can I speak my question or have an answer read aloud?',
        answer:
          'Yes. You can dictate a question instead of typing it, and listen to an answer read aloud. Both use your browser’s built-in speech features, so what you get depends on your browser and device.',
      },
      {
        question: 'Can I print a worksheet or save it as a PDF?',
        answer:
          'Yes. Open a saved resource in the editor and choose Print / Export PDF. This opens your browser’s print dialog, where you can print it or save it as a PDF.',
      },
    ],
  },
  {
    id: 'languages',
    label: 'Languages & Classroom Support',
    items: [
      {
        question: 'Which languages does it support?',
        answer:
          'English, Hindi, Bengali, Telugu, Marathi, Tamil, Gujarati, Kannada, Odia, and Hinglish. Pick whichever your classroom speaks.',
      },
      {
        question: 'Does it work for multi-grade or mixed-ability classrooms?',
        answer:
          'Yes. You can set your classroom type, including multi-grade, mixed-ability or large class, so coaching and generated resources match how you actually teach.',
      },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy & Accuracy',
    items: [
      {
        question: 'Is my saved material private to me?',
        answer: 'Yes. Your resources and history are tied to your own account, so only you can see and edit them.',
      },
      {
        question: 'Is SarasTech aligned with NCERT, CBSE, or my state board?',
        answer:
          'SarasTech creates content from the grade, subject, and topic you give it. It is not tied to any board’s official syllabus or a specific textbook, so check what it generates against your own curriculum before using it.',
      },
      {
        question: 'Can the AI make mistakes?',
        answer:
          'Yes. AI-generated lesson ideas, questions, and answer keys can contain errors, so treat every result as a draft. Review it, edit it in the built-in editor, and check answer keys yourself before it reaches students.',
      },
    ],
  },
];

// Flat list for the FAQPage JSON-LD below; derived so the markup always matches the questions the page renders.
const FAQS = FAQ_CATEGORIES.flatMap((category) => category.items);

// Organization / WebSite / WebPage / WebApplication / FAQPage graph (seo/schema.ts). FAQPage entries derive from FAQS above,
// the array the FAQ section renders, so the data can't drift from the page. Google retired FAQ rich results (May 2026); the
// markup is harmless, valid and read by other consumers, so it stays.
const STRUCTURED_DATA = buildHomeGraph({ title: HOME_TITLE, description: HOME_DESCRIPTION, faqs: FAQS });

export default function HomePage() {
  const { theme, toggleTheme } = usePreferences();
  useDocumentMeta({
    title: HOME_TITLE,
    description: HOME_DESCRIPTION,
    canonical: SITE_URL,
  });
  useJsonLd(STRUCTURED_DATA);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  const menuToggleRef = useRef<HTMLButtonElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  // Escape closes the mobile menu and hands focus back to its toggle.
  useEffect(() => {
    if (!menuOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuToggleRef.current?.focus();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [menuOpen]);

  // The menu lives inside the sticky header bar, which starts below the announcement bar until the page scrolls past it. A fixed CSS
  // max-height can't know that offset, so while the menu is open its height is the space actually left under the header row, which
  // keeps Sign In reachable (by scrolling the menu) at any scroll position. The CSS max-height stays as the no-JS fallback.
  const headerBarRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const bar = headerBarRef.current;
    const menu = menuRef.current;
    if (!menuOpen || !bar || !menu) return;
    const fit = () => {
      const top = Math.max(0, bar.getBoundingClientRect().top);
      const headerRow = bar.querySelector<HTMLElement>('.home-header')?.offsetHeight ?? 0;
      menu.style.maxHeight = `${Math.max(0, window.innerHeight - top - headerRow)}px`;
    };
    fit();
    window.addEventListener('scroll', fit, { passive: true });
    window.addEventListener('resize', fit);
    return () => {
      window.removeEventListener('scroll', fit);
      window.removeEventListener('resize', fit);
      menu.style.maxHeight = '';
    };
  }, [menuOpen]);

  // One-shot reveal of the .home-reveal blocks (see the CSS above .home-reveal-ready). Blocks already in view are marked first so
  // they don't blink out and back in; the rest fade in the moment any part of them enters view, whatever their height.
  useEffect(() => {
    const root = pageRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const blocks = Array.from(root.querySelectorAll<HTMLElement>('.home-reveal'));
    const viewportBottom = window.innerHeight * 0.92;
    const pending: HTMLElement[] = [];
    blocks.forEach((block) => {
      if (block.getBoundingClientRect().top < viewportBottom) block.classList.add('is-revealed');
      else pending.push(block);
    });

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-revealed', 'is-revealing');
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0 },
    );
    pending.forEach((block) => observer.observe(block));
    root.classList.add('home-reveal-ready');

    return () => {
      observer.disconnect();
      root.classList.remove('home-reveal-ready');
      blocks.forEach((block) => block.classList.remove('is-revealed', 'is-revealing'));
    };
  }, []);

  // Sign In / Register open the auth form in a pop-up (components/AuthModal) instead of navigating to /login. Opening pushes
  // a history entry so Back closes the modal and lands here instead of leaving the site.
  const [authMode, setAuthMode] = useState<Mode | null>(null);
  const openAuth = (mode: Mode) => {
    if (authMode === null) {
      window.history.pushState({ authModal: true }, '');
    }
    setAuthMode(mode);
  };
  const closeAuth = () => {
    setAuthMode(null);
    if (window.history.state?.authModal) {
      window.history.back();
    }
  };

  useEffect(() => {
    const handlePopState = () => setAuthMode(null);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Hero product-preview panel, interactive like the demo panel on claude.com/product/claude-code: clicking a Recent item swaps
  // in that scripted exchange, "New chat" clears it, and sending a real question appends it plus a canned "sign in to try it for
  // real" reply, never a fabricated AI answer.
  const [previewScenarioId, setPreviewScenarioId] = useState<string | null>(PREVIEW_SCENARIOS[0].id);
  const [previewDraft, setPreviewDraft] = useState('');
  const [previewSent, setPreviewSent] = useState<string[]>([]);
  const previewScenario = PREVIEW_SCENARIOS.find((s) => s.id === previewScenarioId) ?? null;

  // Collapse behaves like Sidebar.tsx's collapse-to-rail (hides all but the rail toggle, like .sidebar:not(.sidebar-open)). The search icon beside it is decorative.
  const [previewSidebarOpen, setPreviewSidebarOpen] = useState(true);

  function selectPreviewScenario(id: string) {
    setPreviewScenarioId(id);
    setPreviewSent([]);
    setPreviewDraft('');
  }
  function startPreviewChat() {
    setPreviewScenarioId(null);
    setPreviewSent([]);
    setPreviewDraft('');
  }
  function submitPreviewDraft(e: FormEvent) {
    e.preventDefault();
    const text = previewDraft.trim();
    if (!text) return;
    setPreviewSent((sent) => [...sent, text]);
    setPreviewDraft('');
  }

  // The header picks up a shadow past the hero so the sticky bar "lifts" off the content. Passive listener, no rAF: it only toggles a boolean.
  const [headerScrolled, setHeaderScrolled] = useState(false);
  const [faqCategoryId, setFaqCategoryId] = useState(FAQ_CATEGORIES[0].id);
  // The nav marks the last linked section whose top has passed under the header; none while still in the hero.
  const [activeHref, setActiveHref] = useState<string | null>(null);
  useEffect(() => {
    const handleScroll = () => {
      setHeaderScrolled(window.scrollY > 8);
      const passed = NAV_LINKS.map((link) => ({ href: link.href, top: document.querySelector(link.href)?.getBoundingClientRect().top }))
        .filter((s): s is { href: string; top: number } => s.top !== undefined && s.top <= 120)
        .sort((a, b) => b.top - a.top);
      setActiveHref(passed[0]?.href ?? null);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Subtle cursor parallax on the hero glow, skipped under prefers-reduced-motion (checked once, like the CSS-only ambient
  // animations). It sets the transform on every event instead of batching in rAF, since the backdrop's CSS `transition` makes
  // the motion glide and a JS throttle would add complexity for no visible change.
  const heroRef = useRef<HTMLElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const hero = heroRef.current;
    const backdrop = backdropRef.current;
    if (!hero || !backdrop) return;

    const handleMove = (event: MouseEvent) => {
      const rect = hero.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - 0.5;
      const y = (event.clientY - rect.top) / rect.height - 0.5;
      backdrop.style.transform = `translate(${x * 50}px, ${y * 34}px)`;
    };
    const handleLeave = () => {
      backdrop.style.transform = 'translate(0, 0)';
    };
    hero.addEventListener('mousemove', handleMove);
    hero.addEventListener('mouseleave', handleLeave);
    return () => {
      hero.removeEventListener('mousemove', handleMove);
      hero.removeEventListener('mouseleave', handleLeave);
    };
  }, []);

  return (
    <div className="home-page" ref={pageRef}>
      {ANNOUNCEMENT_BAR_ENABLED && <AnnouncementBar />}
      <div ref={headerBarRef} className={`home-header-bar${headerScrolled ? ' home-header-bar--scrolled' : ''}`}>
        <header className="home-header">
          <Link to="/" className="home-brand">
            <img src="/logo.png" alt="SarasTech" className="home-brand-logo" width={34} height={34} />
            <span className="home-brand-name">SarasTech</span>
          </Link>

          <nav className="home-nav" aria-label="Primary">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="home-nav-link"
                aria-current={activeHref === link.href ? 'location' : undefined}
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="home-header-actions">
            <button
              type="button"
              className="icon-btn"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={theme === 'dark'}
            >
              <span className="home-theme-icon" aria-hidden="true">
                <Sun size={18} className={`home-theme-icon-sun${theme === 'dark' ? ' is-active' : ''}`} />
                <Moon size={18} className={`home-theme-icon-moon${theme === 'dark' ? '' : ' is-active'}`} />
              </span>
            </button>
            <button type="button" className="btn-text home-desktop-only" onClick={() => openAuth('login')}>
              Sign In
            </button>
            <button
              type="button"
              className="btn-primary home-header-cta home-register"
              onClick={() => openAuth('register')}
            >
              <span>Register</span>
            </button>
            <button
              type="button"
              ref={menuToggleRef}
              className="icon-btn home-mobile-toggle"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="home-mobile-menu"
            >
              {menuOpen ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
            </button>
          </div>
        </header>

        {menuOpen && (
          <nav className="home-mobile-menu" id="home-mobile-menu" aria-label="Mobile" ref={menuRef}>
            {NAV_LINKS.map((link) => (
              <a key={link.href} href={link.href} className="home-mobile-menu-link" onClick={closeMenu}>
                {link.label}
              </a>
            ))}
            {TOOL_PAGES.map((page) => (
              <Link key={page.path} to={page.path} className="home-mobile-menu-link" onClick={closeMenu}>
                {page.navLabel}
              </Link>
            ))}
            {/* Primary action first, above the quieter Sign In. */}
            <button
              type="button"
              className="btn-primary home-register"
              onClick={() => {
                closeMenu();
                openAuth('register');
              }}
            >
              <span>Register</span>
            </button>
            <button
              type="button"
              className="btn-outline"
              onClick={() => {
                closeMenu();
                openAuth('login');
              }}
            >
              Sign In
            </button>
          </nav>
        )}
      </div>

      <main>
        {/* Funding recognition: a full-width editorial masthead between the header and the hero. Wording is deliberately limited to
            "Seed Fund support" under the Bihar Startup initiative: no amount, date, or grant/equity/partnership claim. No official
            Bihar Startup logo asset is in the project, so none is drawn; this is typography only. */}
        <section className="home-recognition" aria-labelledby="home-recognition-heading">
          <div className="home-recognition-inner">
            <p className="home-recognition-label">
              <span className="home-recognition-dot" aria-hidden="true" />
              Seed Fund Supported
            </p>
            <p className="home-recognition-eyebrow">A proud startup milestone</p>
            <h2 id="home-recognition-heading">
              Proudly Supported by <span className="home-recognition-accent">Bihar Startup</span>
            </h2>
            <div className="home-recognition-detail">
              <p className="home-recognition-desc">
                SarasTech has received Seed Fund support under the Bihar Startup initiative, Government of Bihar.
              </p>
              <p className="home-recognition-tagline">Empowering Innovation. Transforming Education.</p>
            </div>
          </div>
        </section>

        <section className="home-hero" aria-labelledby="home-hero-heading" ref={heroRef}>
          <div className="home-hero-backdrop" aria-hidden="true" ref={backdropRef}>
            <span className="home-hero-glow-c" />
            <span className="home-hero-glow-a" />
            <span className="home-hero-glow-b" />
            <span className="home-hero-dots" />
          </div>

          <div className="home-hero-inner">
            <span className="home-kicker">
              <Sparkles size={13} aria-hidden="true" />
              Made for teachers
            </span>
            <h1 id="home-hero-heading">
              Your <span>AI Teaching Assistant</span> for Everyday <span>Classrooms</span>
            </h1>
            <p className="home-hero-subtitle">
              Ask a question and get a classroom-ready lesson plan, worksheet or quiz, in English or your regional
              language.
            </p>
            <div className="home-hero-cta">
              <button type="button" className="btn-primary home-cta-primary" onClick={() => openAuth('register')}>
                Register
                <ArrowRight size={18} aria-hidden="true" />
              </button>
              {/* Sign In already lives in the header, mobile menu, closing band and footer, so the hero's second action shows what
                  the product does: it jumps to the product tour (HomeTour). */}
              <a href="#see-it-in-action" className="btn-outline home-cta-tour">
                <Play size={16} aria-hidden="true" />
                Watch the 30-sec tour
              </a>
            </div>
          </div>

          <div className="home-hero-visual-wrap">
            <div className="home-hero-visual" aria-label="A preview of the SarasTech Coach screen">
              <div className="home-hero-visual-chrome" aria-hidden="true">
                <span className="home-hero-visual-dot home-hero-visual-dot--red" />
                <span className="home-hero-visual-dot home-hero-visual-dot--yellow" />
                <span className="home-hero-visual-dot home-hero-visual-dot--green" />
                <span className="home-hero-visual-chrome-label">SarasTech Coach</span>
              </div>
              <div className="home-hero-visual-body">
                {/* Real nav, mirroring Sidebar.tsx's new-chat action and recent list; it switches the scripted exchange shown on the right. */}
                <aside
                  className={`home-hero-visual-sidebar${previewSidebarOpen ? '' : ' home-hero-visual-sidebar--collapsed'}`}
                >
                  {previewSidebarOpen ? (
                    <>
                      {/* Mirrors Sidebar.tsx's brand row: logo and "SarasTech" / "Teacher Assistant" on the left, search and
                          collapse on the right. Collapse is real (shrinks to a rail, like .sidebar:not(.sidebar-open)); search is decorative. */}
                      <div className="home-hero-visual-brand">
                        <span className="home-hero-visual-brand-id">
                          <img src="/logo.png" alt="" className="home-hero-visual-brand-logo" />
                          <span className="home-hero-visual-brand-text">
                            <strong className="home-hero-visual-brand-title">SarasTech</strong>
                            <span className="home-hero-visual-brand-sub">Teacher Assistant</span>
                          </span>
                        </span>
                        <span className="home-hero-visual-brand-actions">
                          <span className="home-hero-visual-icon-btn" aria-hidden="true">
                            <Search size={12} strokeWidth={2.4} />
                          </span>
                          <button
                            type="button"
                            className="home-hero-visual-icon-btn"
                            onClick={() => setPreviewSidebarOpen(false)}
                            aria-label="Collapse sidebar"
                          >
                            <PanelLeft size={12} strokeWidth={2.4} />
                          </button>
                        </span>
                      </div>
                      <button type="button" className="home-hero-visual-newchat" onClick={startPreviewChat}>
                        <Plus size={13} strokeWidth={2.4} aria-hidden="true" />
                        New chat
                      </button>
                      <span className="home-hero-visual-sidebar-label">Recent</span>
                      {PREVIEW_SCENARIOS.map((scenario) => (
                        <button
                          type="button"
                          key={scenario.id}
                          className="home-hero-visual-sidebar-item"
                          aria-current={previewScenarioId === scenario.id ? 'true' : undefined}
                          onClick={() => selectPreviewScenario(scenario.id)}
                        >
                          {scenario.title}
                        </button>
                      ))}
                      <span className="home-hero-visual-sidebar-user">
                        <span className="home-hero-visual-avatar">T</span>
                        Teacher
                      </span>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="home-hero-visual-icon-btn"
                      onClick={() => setPreviewSidebarOpen(true)}
                      aria-label="Expand sidebar"
                    >
                      <PanelLeft size={13} strokeWidth={2.4} />
                    </button>
                  )}
                </aside>
                <div className="home-hero-visual-chat">
                  {/* Phones only (CSS hides it above 640px): the sidebar is gone there, so this is how the sample exchanges stay reachable. */}
                  <div className="home-hero-visual-tabs">
                    {PREVIEW_SCENARIOS.map((scenario) => (
                      <button
                        type="button"
                        key={scenario.id}
                        className="home-hero-visual-tab"
                        aria-current={previewScenarioId === scenario.id ? 'true' : undefined}
                        onClick={() => selectPreviewScenario(scenario.id)}
                      >
                        {scenario.short}
                      </button>
                    ))}
                  </div>
                  <div className="home-hero-visual-messages">
                    {previewScenario ? (
                      previewScenario.messages.map((message, i) => (
                        <Fragment key={i}>
                          {message.role === 'ai' && previewScenario.chips && (
                            <span className="home-hero-visual-chips">
                              {previewScenario.chips.map((chip) => (
                                <span className="home-hero-visual-chip" key={chip}>
                                  {chip}
                                </span>
                              ))}
                            </span>
                          )}
                          <p
                            className={`home-hero-visual-msg home-hero-visual-msg--${message.role}`}
                            lang={previewScenario.lang}
                          >
                            {message.text}
                          </p>
                        </Fragment>
                      ))
                    ) : (
                      previewSent.length === 0 && (
                        <p className="home-hero-visual-empty">Type a question below to see SarasTech Coach in action.</p>
                      )
                    )}
                    {/* As in claude.com/product/claude-code's demo panel (which replies "To try Claude, download it here." instead of a
                        fabricated answer), this replies with a real sign-in link, and every message you send gets its own reply. */}
                    {previewSent.flatMap((text, i) => [
                      <p className="home-hero-visual-msg home-hero-visual-msg--user" key={`sent-${i}`}>
                        {text}
                      </p>,
                      <p className="home-hero-visual-msg home-hero-visual-msg--ai" key={`reply-${i}`}>
                        To try SarasTech,{' '}
                        <button type="button" className="auth-link" onClick={() => openAuth('login')}>
                          sign in here
                        </button>
                        .
                      </p>,
                    ])}
                  </div>
                  {/* Mirrors Composer.tsx's two-row shape and copy ("Ask anything about teaching…", "Assistant Mode"), and the input works. */}
                  <form className="home-hero-visual-composer" onSubmit={submitPreviewDraft}>
                    <input
                      className="home-hero-visual-composer-text"
                      type="text"
                      value={previewDraft}
                      onChange={(e) => setPreviewDraft(e.target.value)}
                      placeholder="Ask anything about teaching…"
                      aria-label="Try SarasTech Coach: ask a classroom question"
                    />
                    <div className="home-hero-visual-composer-row">
                      <span className="home-hero-visual-composer-controls">
                        <Plus size={14} strokeWidth={2.4} aria-hidden="true" />
                        <span className="home-hero-visual-mode-pill">Assistant Mode</span>
                      </span>
                      <span className="home-hero-visual-composer-controls">
                        <Mic size={14} strokeWidth={2.4} aria-hidden="true" />
                        <button type="submit" className="home-hero-visual-send" aria-label="Send">
                          <ArrowUp size={14} strokeWidth={2.8} />
                        </button>
                      </span>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </div>

          <ul className="home-hero-points" aria-label="Highlights">
            <li className="home-hero-points-primary">
              <Languages size={15} aria-hidden="true" />
              9 Indian languages + Hinglish
            </li>
            <li className="home-hero-points-primary">
              <GraduationCap size={15} aria-hidden="true" />
              Built for real classrooms
            </li>
          </ul>
        </section>

        <section className="home-section" id="why-sarastech" aria-labelledby="home-problem-heading">
          <div className="home-why-grid">
            <div className="home-why-copy home-reveal">
              <span className="home-eyebrow">Why SarasTech</span>
              <h2 className="home-why-label" id="home-problem-heading">
                Less time preparing, more time teaching
              </h2>
              <p className="home-why-lead">
                Building a lesson plan, worksheet or quiz from scratch, or finding guidance in your own language, takes
                time most teachers don&rsquo;t have between classes.
              </p>
            </div>
            <div className="home-why-panel home-reveal">
              <span className="home-why-icon" aria-hidden="true">
                <Sparkles size={22} strokeWidth={1.8} />
              </span>
              <h3>One place for lesson prep</h3>
              <p>
                SarasTech pairs an AI classroom coach with a generator for lesson plans, worksheets and quizzes, in
                English or your regional language, so you get something usable in minutes.
              </p>
            </div>
          </div>
        </section>

        <HomeTour theme={theme} onGetStarted={() => openAuth('register')} />

        <section className="home-section" id="features" aria-labelledby="home-features-heading">
          <span className="home-eyebrow">Features</span>
          <h2 id="home-features-heading">Tools for planning, teaching and reviewing</h2>
          <div className="home-feature-grid">
            {FEATURES.map((feature, index) => {
              const Icon = feature.icon;
              const isFeatured = index === 0;
              return (
                <article
                  className={`home-feature-card home-reveal${isFeatured ? ' home-feature-card--featured' : ''}`}
                  key={feature.title}
                >
                  <div className="home-feature-copy">
                    <span className="home-feature-icon" aria-hidden="true">
                      <Icon size={22} strokeWidth={1.8} />
                    </span>
                    <h3>{feature.title}</h3>
                    <p>{feature.description}</p>
                    {feature.chips && (
                      <ul className="home-feature-chips">
                        {feature.chips.map((chip) => (
                          <li key={chip}>{chip}</li>
                        ))}
                      </ul>
                    )}
                    {feature.links && (
                      <ul className="home-feature-links" aria-label={`${feature.title} pages`}>
                        {feature.links.map((link) => (
                          <li key={link.to}>
                            <Link to={link.to}>
                              {link.label}
                              <ArrowRight size={14} aria-hidden="true" />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {/* A real Coach answer (public/product/coach-en-*.png) fills the featured card's right half. */}
                  {isFeatured && (
                    <ProductShot
                      name="coach-en"
                      alt="SarasTech Coach suggesting a hands-on fractions activity for Grade 4, tagged Class 3-5 and Mathematics"
                      width={480}
                      height={540}
                      caption="A real answer from SarasTech Coach"
                      fade
                      maxHeight={360}
                    />
                  )}
                </article>
              );
            })}
          </div>
          <p className="home-feature-note">
            Also included: classroom and attendance management tools, so your class lists, students, and daily
            attendance live alongside your teaching materials.
          </p>
        </section>

        <section className="home-section home-section--muted" id="how-it-works" aria-labelledby="home-steps-heading">
          <div className="home-how">
            <div className="home-how-main">
              <div className="home-head">
                <span className="home-eyebrow">How It Works</span>
                <h2 id="home-steps-heading">From Question to Classroom-Ready Resource</h2>
              </div>
              <ol className="home-steps home-steps--stacked">
                {STEPS.map((step, index) => (
                  <li className="home-step home-reveal" key={step.title}>
                    <span className="home-step-number" aria-hidden="true">
                      {index + 1}
                    </span>
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </li>
                ))}
              </ol>
              <p className="home-how-guide">
                New to AI lesson planning? <Link to={guideAiLessonPlanning.path}>Read the step-by-step guide</Link>.
              </p>
            </div>
            {/* A real generated worksheet (Generator → Preview). */}
            <ProductShot
              name="generator-worksheet"
              alt="A Class 3-5 Science worksheet on parts of a plant, generated by SarasTech, with a multiple-choice question and its correct answer marked"
              width={464}
              height={678}
              caption="A worksheet generated in SarasTech"
            />
          </div>
        </section>

        <section className="home-section" aria-labelledby="home-audience-heading">
          <div className="home-audience home-reveal">
            {/* A real Hindi answer — the language claim, shown instead of told. */}
            <ProductShot
              name="coach-hi"
              alt="SarasTech Coach explaining the water cycle for Class 5 in Hindi, in Devanagari script"
              width={480}
              height={540}
              caption="A real SarasTech Coach answer in Hindi (हिंदी)"
              fade
              maxHeight={440}
            />
            <div className="home-audience-copy">
              <div className="home-head">
                <span className="home-eyebrow">Made for India</span>
                <h2 id="home-audience-heading">Built for Real Indian Classrooms</h2>
              </div>
              <p className="home-audience-lead">
                Practical AI support for everyday teaching, from lesson planning and classroom activities to
                assessments and teaching resources, with support for multiple Indian languages.
              </p>
              <ul className="home-audience-list">
                {CLASSROOM_FACTS.map((fact) => (
                  <li key={fact}>
                    <span className="home-audience-check" aria-hidden="true">
                      <Check size={14} strokeWidth={2.4} />
                    </span>
                    <p>{fact}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* For Schools & Organizations: the one B2B surface on a self-serve signup page. Placed before the closing sections
            because a visitor here has already seen the product working, so this is where a school or org evaluator is qualified. */}
        {/* Full-width photo with a centred glass panel (see public-home.css). */}
        <section className="home-schools" id="schools" aria-labelledby="home-schools-heading">
          <div className="home-schools-card home-reveal">
            <div className="home-schools-copy">
              <span className="home-eyebrow">For Schools &amp; Organizations</span>
              <h2 id="home-schools-heading">Bring SarasTech to your teachers</h2>
              <p>
                Rolling out AI-assisted lesson planning, worksheets, and classroom tools across your school or
                organization? Talk to the SarasTech team and see the real product on a call.
              </p>
            </div>
            <div className="home-schools-actions">
              <Link to="/schedule-demo" className="btn-primary home-schools-cta">
                <span>Schedule a Call</span>
                <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <button type="button" className="home-schools-register" onClick={() => openAuth('register')}>
                Register Now
              </button>
            </div>
          </div>
        </section>

        <section className="home-section" id="android" aria-labelledby="home-android-heading">
          <div className="home-android-card home-reveal">
            <span className="home-android-icon" aria-hidden="true">
              <Smartphone size={26} strokeWidth={1.8} />
            </span>
            <div className="home-android-copy">
              <span className="home-android-eyebrow">Coming soon</span>
              <h2 id="home-android-heading">SarasTech for Android is on the way</h2>
              <p>
                We&rsquo;re building the SarasTech Android app so you can use your AI teaching assistant on your
                phone. Web is available today.
              </p>
            </div>
            <a className="btn-primary home-android-cta" href="#follow">
              Follow for updates
              <ArrowRight size={18} aria-hidden="true" />
            </a>
          </div>
        </section>

        <section className="home-section" id="faq" aria-labelledby="home-faq-heading">
          <div className="home-faq-layout">
            <div className="home-faq-side">
              <div className="home-head">
                <span className="home-eyebrow">FAQ</span>
                {/* Not shown, but kept: it names the section for assistive tech (aria-labelledby above) and keeps the page's heading outline. */}
                <h2 id="home-faq-heading" className="visually-hidden">Frequently Asked Questions</h2>
              </div>
              {/* A group of buttons, not a <nav>: these switch which questions are shown rather than navigate anywhere. */}
              <div className="home-faq-cats" role="group" aria-label="FAQ categories">
                {FAQ_CATEGORIES.map((category) => (
                  <button
                    type="button"
                    key={category.id}
                    className={`home-faq-cat${category.id === faqCategoryId ? ' active' : ''}`}
                    aria-pressed={category.id === faqCategoryId}
                    aria-controls={`home-faq-panel-${category.id}`}
                    onClick={() => setFaqCategoryId(category.id)}
                  >
                    {category.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="home-faq-list home-reveal">
              {/* Every category stays in the DOM and inactive ones are `hidden`, so all answers remain in the page. Each panel has
                  its own details name= so it is a native exclusive accordion (HTML Living Standard): opening one collapses the
                  other, with no React state. A state-based version closed everything, since setting `open` programmatically
                  fires another native "toggle" event. */}
              {FAQ_CATEGORIES.map((category) => (
                <div
                  className="home-faq-panel"
                  id={`home-faq-panel-${category.id}`}
                  key={category.id}
                  hidden={category.id !== faqCategoryId}
                >
                  {category.items.map((faq) => (
                    <details className="home-faq-item" key={faq.question} name={`home-faq-${category.id}`}>
                      <summary className="home-faq-question">
                        <span>{faq.question}</span>
                        <ChevronDown className="home-faq-chevron" size={18} aria-hidden="true" />
                      </summary>
                      <p className="home-faq-answer">{faq.answer}</p>
                    </details>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="home-cta-band" aria-labelledby="home-final-cta-heading">
          <div className="home-cta-band-inner home-reveal">
            <h2 id="home-final-cta-heading">Try it on your next lesson</h2>
            <p>
              Create a teacher account, ask your first classroom question, and get a lesson plan, worksheet or quiz in
              your language.
            </p>
            <div className="home-hero-cta">
              <button
                type="button"
                className="btn-outline home-cta-outline-inverse"
                onClick={() => openAuth('login')}
              >
                Sign In
              </button>
              <button type="button" className="btn-primary home-cta-primary" onClick={() => openAuth('register')}>
                <span>Register</span>
                <ArrowRight size={18} aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>

      </main>

      <footer className="home-footer">
        <div className="home-footer-inner">
          <div className="home-footer-col">
            <div className="home-footer-brand-row">
              <img src="/logo.png" alt="" className="home-footer-logo" width={24} height={24} />
              <span>SarasTech</span>
            </div>
            <p className="home-footer-tagline">An AI teaching assistant built for everyday classroom work in India.</p>
            <SocialLinks />
          </div>
          <div className="home-footer-col">
            <h4>Product</h4>
            <ul>
              <li>
                <a href="#why-sarastech">Why SarasTech</a>
              </li>
              <li>
                <a href="#features">Features</a>
              </li>
              <li>
                <a href="#how-it-works">How It Works</a>
              </li>
              <li>
                <a href="#faq">FAQ</a>
              </li>
            </ul>
          </div>
          <FooterSeoColumns />
          <div className="home-footer-col">
            <h4>Account &amp; Legal</h4>
            <ul>
              <li>
                <button type="button" className="home-footer-link-btn" onClick={() => openAuth('login')}>
                  Sign In
                </button>
              </li>
              <li>
                <Link to={ABOUT_PAGE.path}>About SarasTech</Link>
              </li>
              <li>
                <Link to="/terms">Terms of Service</Link>
              </li>
              <li>
                <Link to="/privacy">Privacy Policy</Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="home-footer-bottom">© {new Date().getFullYear()} SarasTech</div>
      </footer>

      <AuthModal
        open={authMode !== null}
        mode={authMode ?? 'login'}
        theme={theme}
        onClose={closeAuth}
        returnFocusRef={menuToggleRef}
      />
    </div>
  );
}
