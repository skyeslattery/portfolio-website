import React, { useCallback, useEffect, useRef, useState } from 'react';
import { OceanCanvas } from './components/OceanCanvas';
import { LogoMark } from './components/Logos';
import { FrostLayer } from './components/Frost';
import { EXPERIENCES, NAV_SECTIONS, PROJECTS } from './data/portfolio';

function getThemeTokens(dark) {
  return {
    bodyBg: dark ? '#09090a' : '#f0ede6',
    bodyText: dark ? '#f2ede4' : '#141311',
    title: dark ? '#f2ede4' : '#141311',
    body: dark ? '#cbc5bb' : '#2f2d29',
    muted: dark ? '#9c968b' : '#5c5952',
    dim: dark ? '#7e786e' : '#757067',
    link: dark ? '#e3ddd2' : '#1f1e1b',
    navActive: dark ? '#f2ede4' : '#141311',
    navIdle: dark ? '#8e887d' : '#757067',
    borderSubtle: dark ? 'rgba(255,255,255,0.08)' : 'rgba(20,19,17,0.10)',
    dot: dark ? '#8e887d' : '#6c6860',
    hoverBorder: dark ? 'rgba(242,237,228,0.22)' : 'rgba(20,19,17,0.24)',
    glassTint: dark ? 'rgba(12,12,14,0.38)' : 'rgba(252,250,245,0.66)',
    glassStyle: {
      border: dark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(20,19,17,0.11)',
      boxShadow: dark ? '0 8px 24px rgba(0,0,0,0.30)' : '0 8px 24px rgba(20,18,15,0.05)'
    },
    chipStyle: {
      backgroundColor: dark ? 'rgba(255,255,255,0.04)' : 'rgba(20,19,17,0.045)',
      border: dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(20,19,17,0.10)',
      color: dark ? '#d4cfc5' : '#262421'
    },
    ctaStyle: {
      backgroundColor: dark ? '#f2ede4' : '#141311',
      color: dark ? '#09090a' : '#f0ede6'
    },
    toggleStyle: {
      backgroundColor: dark ? 'rgba(9,9,10,0.55)' : 'rgba(252,250,245,0.68)',
      border: dark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(20,19,17,0.12)',
      color: dark ? '#d4cfc5' : '#262421',
      boxShadow: dark
        ? '0 8px 24px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.07)'
        : '0 8px 20px rgba(20,18,15,0.08), inset 0 1px 0 rgba(255,255,255,0.9)'
    }
  };
}

export default function App() {
  const [isDark, setIsDark] = useState(true);
  const [openProjects, setOpenProjects] = useState(() => new Set([0]));
  const [navRevealed, setNavRevealed] = useState(false);
  const [activeSection, setActiveSection] = useState('home');

  const sectionRefs = useRef({});
  const sectionBoundsRef = useRef(null);
  const scrollTickingRef = useRef(false);

  const tokens = getThemeTokens(isDark);

  const cacheSectionMetrics = useCallback(() => {
    const sy = window.scrollY || 0;
    const next = [];
    for (let i = 0; i < NAV_SECTIONS.length; i++) {
      const id = NAV_SECTIONS[i];
      const el = sectionRefs.current[id];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      next.push({ id, top: rect.top + sy, bottom: rect.bottom + sy });
    }
    sectionBoundsRef.current = next;
  }, []);

  const updateScrollSection = useCallback(() => {
    const y = window.scrollY || 0;
    const h = window.innerHeight || 720;
    const revealed = y > Math.max(220, h * 0.42);
    setNavRevealed((prev) => (prev === revealed ? prev : revealed));

    if (!sectionBoundsRef.current) cacheSectionMetrics();
    const bounds = sectionBoundsRef.current || [];
    const probeY = y + 160;
    let current = 'home';
    for (let i = 0; i < bounds.length; i++) {
      const s = bounds[i];
      if (s.top <= probeY && s.bottom >= probeY) {
        current = s.id;
        break;
      }
    }
    setActiveSection((prev) => (prev === current ? prev : current));
  }, [cacheSectionMetrics]);

  useEffect(() => {
    document.body.style.backgroundColor = tokens.bodyBg;
    document.body.style.color = tokens.bodyText;
    document.documentElement.style.setProperty('--row-hover-border', tokens.hoverBorder);
  }, [tokens.bodyBg, tokens.bodyText, tokens.hoverBorder]);

  useEffect(() => {
    cacheSectionMetrics();
    updateScrollSection();

    function onScroll() {
      if (scrollTickingRef.current) return;
      scrollTickingRef.current = true;
      requestAnimationFrame(() => {
        scrollTickingRef.current = false;
        updateScrollSection();
      });
    }

    function onResize() {
      cacheSectionMetrics();
      updateScrollSection();
    }

    function onKeyDown(e) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key && e.key.toLowerCase() === 't') {
        setIsDark((prev) => !prev);
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [cacheSectionMetrics, updateScrollSection]);

  const toggleProject = useCallback((idx) => {
    setOpenProjects((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
    setTimeout(cacheSectionMetrics, 240);
  }, [cacheSectionMetrics]);

  const setSectionRef = (id) => (el) => {
    sectionRefs.current[id] = el;
  };

  return (
    <div
      className={`min-h-screen overflow-x-clip antialiased ${
        isDark
          ? 'text-[#f2ede4] selection:bg-[#f2ede4] selection:text-[#09090a]'
          : 'text-[#141311] selection:bg-[#141311] selection:text-[#f0ede6]'
      }`}
    >
      <OceanCanvas isDark={isDark} />

      <div className="relative z-10">
        <header
          id="nav-header"
          className={`fixed top-5 inset-x-0 z-30 flex justify-center px-4 pointer-events-none transition-[opacity,transform] duration-200 ${
            navRevealed ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-2'
          }`}
        >
          <nav
            id="nav-pill"
            className={`${
              navRevealed ? 'pointer-events-auto' : 'pointer-events-none'
            } flex items-center gap-5 sm:gap-7 px-5 py-2 rounded-full border backdrop-blur-[6px] text-xs font-mono tracking-wide ${
              isDark
                ? 'border-white/[0.11] bg-[#09090a]/45 shadow-[0_8px_28px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.08)]'
                : 'border-black/[0.11] bg-[#faf8f3]/65 shadow-[0_8px_24px_rgba(20,18,15,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]'
            }`}
          >
            {NAV_SECTIONS.map((id) => (
              <a
                key={id}
                href={`#${id}`}
                style={{ color: activeSection === id ? tokens.navActive : tokens.navIdle }}
              >
                {id}
              </a>
            ))}
          </nav>
        </header>

        <section
          id="home"
          ref={setSectionRef('home')}
          className="min-h-[92vh] flex flex-col items-center justify-center px-6 text-center"
        >
          <div className="max-w-2xl mx-auto">
            <h1
              className="text-4xl sm:text-5xl md:text-6xl font-light tracking-[-0.03em] mb-3"
              style={{ color: tokens.title }}
            >
              skye slattery
            </h1>
            <p className="text-xs font-mono tracking-wider mb-8" style={{ color: tokens.dim }}>
              nyc
            </p>
            <div className="flex items-center justify-center gap-6 text-xs font-mono">
              <a
                href="https://github.com/skyeslattery"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: tokens.link }}
              >
                github ↗
              </a>
              <a
                href="https://linkedin.com/in/skyeslattery"
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: tokens.link }}
              >
                linkedin ↗
              </a>
              <a href="mailto:dss354@cornell.edu" style={{ color: tokens.link }}>
                email ↗
              </a>
            </div>
          </div>
        </section>

        <section id="about" ref={setSectionRef('about')} className="py-24 px-6">
          <div className="max-w-3xl mx-auto">
            <div className="flex items-center gap-4 mb-10">
              <h2
                className="text-xs font-mono tracking-[0.28em] uppercase shrink-0"
                style={{ color: tokens.dim }}
              >
                about
              </h2>
              <div className="h-px flex-1 border-t" style={{ borderColor: tokens.borderSubtle }} />
            </div>
            <div className="glass rounded-xl p-7 md:p-8 flex flex-col gap-4" style={tokens.glassStyle}>
              <FrostLayer tint={tokens.glassTint} />
              <p className="text-sm font-light leading-relaxed" style={{ color: tokens.body }}>
                cornell cs '27, nyc. i love working on backend infrastructure, distributed systems, and ai/ml :D
              </p>
              <p className="text-sm font-light leading-relaxed" style={{ color: tokens.body }}>
                previously at google (vertex ai) and ramp.
              </p>
            </div>
          </div>
        </section>

        <section id="experience" ref={setSectionRef('experience')} className="py-24 px-6">
          <div className="max-w-5xl mx-auto">
            <div className="flex items-center gap-4 mb-10">
              <h2
                className="text-xs font-mono tracking-[0.28em] uppercase shrink-0"
                style={{ color: tokens.dim }}
              >
                experience
              </h2>
              <div className="h-px flex-1 border-t" style={{ borderColor: tokens.borderSubtle }} />
            </div>
            <div className="glass rounded-xl" style={tokens.glassStyle}>
              <FrostLayer tint={tokens.glassTint} />
              {EXPERIENCES.map((exp, idx) => (
                <div
                  key={exp.company}
                  style={{
                    '--brand': isDark ? exp.accentDark : exp.accentLight,
                    borderColor: tokens.borderSubtle
                  }}
                  className={`exp-row p-6 md:px-7 md:py-6 grid md:grid-cols-12 gap-5 items-start ${
                    idx > 0 ? 'border-t' : ''
                  }`}
                >
                  <div className="md:col-span-5 flex items-start gap-3.5">
                    <span
                      className="logo-chip w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                      style={tokens.chipStyle}
                    >
                      <LogoMark name={exp.logo} />
                    </span>
                    <div>
                      <h3 className="text-base font-normal" style={{ color: tokens.title }}>
                        {exp.title}
                      </h3>
                      <p className="text-xs font-mono mt-0.5" style={{ color: tokens.muted }}>
                        {exp.company}
                      </p>
                      <p className="text-[11px] font-mono mt-1.5" style={{ color: tokens.dim }}>
                        {exp.period}
                      </p>
                    </div>
                  </div>
                  <ul className="md:col-span-7 space-y-2">
                    {exp.description.map((item) => (
                      <li
                        key={item}
                        className="text-sm font-light leading-relaxed flex items-start gap-2.5"
                        style={{ color: tokens.body }}
                      >
                        <span
                          className="mt-2 w-1 h-1 rounded-full shrink-0"
                          style={{ backgroundColor: tokens.dot }}
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="projects" ref={setSectionRef('projects')} className="py-24 px-6">
          <div className="max-w-5xl mx-auto">
            <div className="flex items-center gap-4 mb-10">
              <h2
                className="text-xs font-mono tracking-[0.28em] uppercase shrink-0"
                style={{ color: tokens.dim }}
              >
                projects
              </h2>
              <div className="h-px flex-1 border-t" style={{ borderColor: tokens.borderSubtle }} />
            </div>
            <div className="space-y-2.5">
              {PROJECTS.map((proj, idx) => {
                const isOpen = openProjects.has(idx);
                return (
                  <article
                    key={proj.name}
                    style={{
                      ...tokens.glassStyle,
                      '--brand': isDark ? proj.accentDark : proj.accentLight
                    }}
                    className={`glass proj-row rounded-xl px-5 py-4 md:px-6 ${isOpen ? 'is-open' : ''}`}
                  >
                    <FrostLayer tint={tokens.glassTint} />
                    <div
                      className="flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                      onClick={(ev) => {
                        if (ev.target.closest('a')) return;
                        toggleProject(idx);
                      }}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <span
                          className="logo-chip w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                          style={tokens.chipStyle}
                        >
                          <LogoMark name={proj.logo} />
                        </span>
                        <h3 className="text-base font-normal" style={{ color: tokens.title }}>
                          {proj.name}
                        </h3>
                        {proj.badge ? (
                          <span
                            className="hidden sm:inline-block text-[11px] font-mono px-2 py-0.5 rounded-full"
                            style={{ ...tokens.chipStyle, color: tokens.dim }}
                          >
                            {proj.badge}
                          </span>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <div className="flex items-center gap-3 text-[11px] font-mono">
                          {proj.links.map((lk) => (
                            <a
                              key={lk.label}
                              href={lk.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: tokens.link }}
                            >
                              {lk.label} ↗
                            </a>
                          ))}
                        </div>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={isOpen ? `collapse ${proj.name}` : `expand ${proj.name}`}
                          onClick={(ev) => {
                            ev.stopPropagation();
                            toggleProject(idx);
                          }}
                          className="text-xs font-mono w-5 text-center leading-none select-none"
                          style={{ color: tokens.dim }}
                        >
                          {isOpen ? '−' : '+'}
                        </button>
                      </div>
                    </div>
                    <div className="proj-drawer">
                      <div>
                        <div
                          className="pt-4 mt-4 border-t flex flex-col md:flex-row md:items-center justify-between gap-4"
                          style={{ borderColor: tokens.borderSubtle }}
                        >
                          <p
                            className="text-sm font-light leading-relaxed max-w-2xl"
                            style={{ color: tokens.body }}
                          >
                            {proj.description}
                          </p>
                          <div className="flex flex-wrap gap-1.5 shrink-0">
                            {proj.tech.map((t) => (
                              <span
                                key={t}
                                className="px-2 py-0.5 rounded text-[11px] font-mono"
                                style={tokens.chipStyle}
                              >
                                {t}
                              </span>
                            ))}
                            {proj.highlights.map((h) => (
                              <span
                                key={h}
                                className="text-[11px] font-mono px-2 py-0.5 rounded-full"
                                style={{ ...tokens.chipStyle, color: tokens.dim }}
                              >
                                {h}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section id="contact" ref={setSectionRef('contact')} className="py-24 px-6">
          <div className="max-w-5xl mx-auto">
            <div className="flex items-center gap-4 mb-10">
              <h2
                className="text-xs font-mono tracking-[0.28em] uppercase shrink-0"
                style={{ color: tokens.dim }}
              >
                contact
              </h2>
              <div className="h-px flex-1 border-t" style={{ borderColor: tokens.borderSubtle }} />
            </div>
            <div
              className="glass rounded-xl px-6 py-5 md:px-7 md:py-5 flex flex-col md:flex-row md:items-center justify-between gap-5"
              style={tokens.glassStyle}
            >
              <FrostLayer tint={tokens.glassTint} />
              <p className="text-lg font-light" style={{ color: tokens.title }}>
                let's build something
              </p>
              <div className="flex flex-wrap items-center gap-5 text-xs font-mono">
                <a href="mailto:dss354@cornell.edu" style={{ color: tokens.link }}>
                  dss354@cornell.edu
                </a>
                <a
                  href="https://www.linkedin.com/in/skyeslattery/"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: tokens.link }}
                >
                  linkedin.com ↗
                </a>
                <a
                  href="https://github.com/skyeslattery"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: tokens.link }}
                >
                  github.com ↗
                </a>
                <a
                  id="cta-btn"
                  href="mailto:dss354@cornell.edu"
                  style={tokens.ctaStyle}
                  className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-mono tracking-wide transition-colors duration-200"
                >
                  start a conversation ↗
                </a>
              </div>
            </div>
          </div>
        </section>

        <footer className="py-10 px-6 text-center">
          <p className="text-xs font-mono tracking-wider" style={{ color: tokens.dim }}>
            © 2026 skye slattery · built with react & tailwind css
          </p>
        </footer>
      </div>

      <button
        id="theme-toggle"
        type="button"
        onClick={() => setIsDark((prev) => !prev)}
        aria-label={isDark ? 'switch to light theme' : 'switch to dark theme'}
        title="switch theme (t)"
        style={tokens.toggleStyle}
        className="fixed bottom-5 right-5 z-30 w-8 h-8 rounded-full flex items-center justify-center backdrop-blur-[6px] transition-[border-color,background-color,color] duration-200 cursor-pointer"
      >
        <svg
          viewBox="0 0 24 24"
          className="w-3.5 h-3.5 transition-transform duration-300"
          style={{ transform: isDark ? 'rotate(0deg)' : 'rotate(180deg)' }}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor" />
        </svg>
      </button>
    </div>
  );
}
