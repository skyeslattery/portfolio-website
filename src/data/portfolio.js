export const NAV_SECTIONS = ['home', 'about', 'experience', 'projects', 'contact'];

export const PROJECTS = [
  {
    name: 'eatery',
    logo: 'eatery',
    accentDark: '#60a5fa',
    accentLight: '#2563eb',
    badge: '10,000+ active users',
    tech: ['typescript', 'express', 'postgresql'],
    description: 'cross-platform dining app with 10,000+ monthly active users. refactored core systems for improved scalability and security.',
    highlights: ['4.7 rating'],
    links: [
      { label: 'github', url: 'https://github.com/cuappdev/eatery-blue-backend' },
      { label: 'app store', url: 'https://apps.apple.com/app/id1089672962' }
    ]
  },
  {
    name: 'high-throughput log aggregator',
    logo: 'log',
    accentDark: '#22d3ee',
    accentLight: '#0891b2',
    badge: null,
    tech: ['go', 'grpc', 'protobuf', 'lsm-tree'],
    description: 'distributed logging system in go sustaining 3.8m+ writes/second on a custom lsm-tree storage engine with binary grpc and protobuf networking.',
    highlights: ['3.8m+ writes/s'],
    links: []
  },
  {
    name: 'score',
    logo: 'score',
    accentDark: '#fb923c',
    accentLight: '#ea580c',
    badge: null,
    tech: ['python', 'mongodb', 'graphql'],
    description: 'cross-platform sports app for cornell students. improved data retrieval speed by 300% through graphql and mongodb optimization.',
    highlights: ['300% faster'],
    links: [
      { label: 'github', url: 'https://github.com/cuappdev/score-backend' },
      { label: 'app store', url: 'https://apps.apple.com/us/app/score-cornell-sports/id6742861913' }
    ]
  },
  {
    name: 'snail survival',
    logo: 'snail',
    accentDark: '#a3e635',
    accentLight: '#4d7c0f',
    badge: '230+ wau',
    tech: ['javascript', 'chrome api'],
    description: 'chrome extension game with 230+ weekly active users across 50+ countries. designed dynamic gameplay and difficulty adjustment.',
    highlights: ['50+ countries'],
    links: [
      { label: 'github', url: 'https://github.com/skyeslattery/snail-survival' },
      { label: 'chrome store', url: 'https://chromewebstore.google.com/detail/snail-survival/hfbhgeoipeeihbacnjhndjlankpfalhn' }
    ]
  }
];

export const EXPERIENCES = [
  {
    title: 'software engineering intern',
    company: 'ramp',
    logo: 'ramp',
    accentDark: '#e4f222',
    accentLight: '#859100',
    period: 'sep 2026 - dec 2026',
    description: [
      'banking, backend',
      'built a browser agent in the ramp chrome extension to migrate business payroll funding to ramp checking end to end',
      'extended the developer api with ramp checking transaction endpoints, alongside ask ramp / mcp banking tools and slack transfer alerts',
      'shipped external bank-linking webhooks and proactive one-click fixes for failed debit settings'
    ]
  },
  {
    title: 'software engineering intern',
    company: 'google',
    logo: 'google',
    accentDark: '#8ab4f8',
    accentLight: '#1a73e8',
    period: 'may 2026 - aug 2026',
    description: [
      'vertex ai, core infrastructure',
      'built a python ai orchestration agent to automate on-call playbooks, rollbacks, release checks, and flaky test fixes',
      'redesigned a scheduled pipeline runner hot path around dml-first snapshot reads to cut contention'
    ]
  },
  {
    title: 'software engineering intern',
    company: 'onestream software',
    logo: 'onestream',
    accentDark: '#7dd3fc',
    accentLight: '#0284c7',
    period: 'may 2025 - aug 2025',
    description: [
      'platform team - backend and automation',
      'built tooling to streamline api testing across the org',
      'worked with devops and qa to contribute to enterprise-level financial planning software'
    ]
  },
  {
    title: 'backend developer & teaching staff',
    company: 'cornell university / cornell appdev',
    logo: 'cornell',
    accentDark: '#f87171',
    accentLight: '#b31b1b',
    period: 'sep 2024 - present',
    description: [
      'built and maintained backend for apps used by 50%+ of cornell undergraduates',
      'taught cornell-accredited course on backend development to 70+ students',
      'supported 150+ students in analysis of algorithms course'
    ]
  }
];
