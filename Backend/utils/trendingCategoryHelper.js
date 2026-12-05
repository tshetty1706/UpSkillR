const TRENDING_CATEGORIES = [
  'All Updates',
  'Technology Trends',
  'Upcoming Courses',
  'AI & Machine Learning',
  'Web Development',
  'Cybersecurity',
  'Cloud & DevOps',
  'Career & Industry'
];

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: "'",
  lsquo: "'",
  rdquo: '"',
  ldquo: '"',
  ndash: '-',
  mdash: '-',
  hellip: '...'
};

const decodeHtmlEntities = (str) => {
  if (!str || typeof str !== 'string') return '';
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    })
    .replace(/&([a-zA-Z]+);/g, (full, name) => NAMED_ENTITIES[name.toLowerCase()] ?? full);
};

/**
 * Strips HTML tags and decodes entities safely into plain text.
 */
const sanitizePlainText = (raw, maxLen = 400) => {
  if (!raw || typeof raw !== 'string') return '';
  // Decode entities first, strip HTML tags, then strip any remaining angle-bracket fragments
  const withoutScripts = raw
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const decoded = decodeHtmlEntities(withoutScripts);
  const stripped = decoded
    .replace(/<[^>]*>/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!maxLen || stripped.length <= maxLen) return stripped;
  const sliced = stripped.slice(0, maxLen).trim();
  const lastSpace = sliced.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.6 ? sliced.slice(0, lastSpace) : sliced).trim()}...`;
};

/**
 * Strictly validates HTTP/HTTPS external URLs to reject javascript:, data:, or malformed links.
 */
const validateExternalUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
};

/**
 * Normalizes URLs for deduplication by removing tracking query params & trailing slashes.
 */
const TRACKING_QUERY_PARAMS = new Set([
  'ref',
  'source',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
  'igshid',
  's',
  'si',
  'feature'
]);

const normalizeUrlForDedup = (rawUrl) => {
  const valid = validateExternalUrl(rawUrl);
  if (!valid) return '';
  try {
    const u = new URL(valid);
    for (const key of Array.from(u.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_QUERY_PARAMS.has(lower)) {
        u.searchParams.delete(key);
      }
    }
    u.protocol = 'https:';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    u.hash = '';
    const serialized = u.toString().replace(/\/amp\/?$/i, '').replace(/\/+$/, '');
    return serialized.toLowerCase();
  } catch {
    return valid.toLowerCase();
  }
};

const normalizeTitleForDedup = (title) => {
  return String(title || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
};

const formatShortDate = (dateInput) => {
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'Recent';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
};

const estimateReadTime = (text) => {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  const mins = Math.max(2, Math.min(8, Math.ceil(words / 180) + 1));
  return `${mins} min read`;
};

const getInitials = (name, fallback = 'TR') => {
  const clean = String(name || '').trim();
  if (!clean) return fallback;
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
};

const makeSlug = (title, idSuffix = '') => {
  const base = String(title || 'update')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72) || 'update';
  return idSuffix ? `${base}-${idSuffix}` : base;
};

const CATEGORY_RULES = [
  {
    category: 'Upcoming Courses',
    adminOnly: true,
    keywords: [
      'upcoming course',
      'coming soon',
      'new course',
      'course launch',
      'launching soon',
      'curriculum in development',
      'enrollment opening'
    ]
  },
  {
    category: 'Cybersecurity',
    keywords: [
      'cybersecurity',
      'security',
      'vulnerability',
      'cve-',
      'ransomware',
      'malware',
      'phishing',
      'zero-day',
      'owasp',
      'appsec',
      'infosec',
      'breach',
      'exploit',
      'auth',
      'encryption'
    ]
  },
  {
    category: 'AI & Machine Learning',
    keywords: [
      'artificial intelligence',
      'machine learning',
      'data science',
      'pytorch',
      'tensorflow',
      'llm',
      'ai agent',
      'ai agents',
      'multi-agent',
      'agentic',
      'openai',
      'anthropic',
      'claude',
      'gemini',
      'gpt',
      'deep learning',
      'neural',
      'rag',
      'model',
      'generative ai',
      'genai',
      'copilot',
      'ai '
    ]
  },
  {
    category: 'Cloud & DevOps',
    keywords: [
      'kubernetes',
      'docker',
      'devops',
      'cloud',
      'aws',
      'azure',
      'gcp',
      'terraform',
      'ci/cd',
      'container',
      'serverless',
      'microservices',
      'observability',
      'linux',
      'infrastructure'
    ]
  },
  {
    category: 'Web Development',
    keywords: [
      'react',
      'next.js',
      'nextjs',
      'javascript',
      'typescript',
      'css',
      'html',
      'frontend',
      'web dev',
      'browser',
      'vite',
      'node.js',
      'nodejs',
      'vue',
      'angular',
      'tailwind',
      'api',
      'graphql'
    ]
  },
  {
    category: 'Career & Industry',
    keywords: [
      'career',
      'hiring',
      'interview',
      'developer survey',
      'salary',
      'layoff',
      'job market',
      'engineering team',
      'leadership',
      'skills gap',
      'remote work',
      'industry',
      'certification'
    ]
  }
];

const classifyTechCategory = ({
  title = '',
  description = '',
  tags = [],
  explicitCategory = '',
  allowUpcoming = false
}) => {
  const validExplicit = TRENDING_CATEGORIES.find(
    (c) => c !== 'All Updates' && c.toLowerCase() === String(explicitCategory || '').trim().toLowerCase()
  );
  if (validExplicit && (allowUpcoming || validExplicit !== 'Upcoming Courses')) {
    return validExplicit;
  }

  const haystack = ` ${title} ${description} ${(Array.isArray(tags) ? tags.join(' ') : '')} `.toLowerCase();

  for (const rule of CATEGORY_RULES) {
    if (rule.adminOnly && !allowUpcoming) continue;
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return rule.category;
    }
  }

  return 'Technology Trends';
};

const TAG_LEXICON = [
  'AI Agents',
  'LLMs',
  'Machine Learning',
  'Cybersecurity',
  'Web Dev',
  'React',
  'TypeScript',
  'JavaScript',
  'Node.js',
  'Python',
  'Cloud',
  'DevOps',
  'Kubernetes',
  'Docker',
  'Data Science',
  'Open Source',
  'Developer Tools',
  'Software Engineering'
];

const extractTags = ({ explicitTags = [], title = '', description = '', category = 'Technology Trends', maxTags = 4 }) => {
  const out = [];
  const seen = new Set();

  const pushTag = (raw) => {
    const clean = sanitizePlainText(String(raw || ''), 28).replace(/^#/, '');
    if (!clean) return;
    const key = clean.toLowerCase();
    if (!seen.has(key) && out.length < maxTags) {
      seen.add(key);
      out.push(clean);
    }
  };

  if (Array.isArray(explicitTags)) {
    explicitTags.forEach(pushTag);
  }

  if (out.length < maxTags) {
    const text = `${title} ${description}`.toLowerCase();
    for (const candidate of TAG_LEXICON) {
      if (text.includes(candidate.toLowerCase())) {
        pushTag(candidate);
      }
      if (out.length >= maxTags) break;
    }
  }

  if (out.length === 0 && category && category !== 'All Updates') {
    pushTag(category);
  }

  return out;
};

const DEFAULT_UPCOMING_COURSES_COVER = '/assets/upcoming-courses-cover.jpg';

const SAFE_LOCAL_ASSET_PATH_RE = /^\/assets\/[a-zA-Z0-9_.\-/]+$/;

const validateCoverImageUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (SAFE_LOCAL_ASSET_PATH_RE.test(trimmed) && !trimmed.includes('..') && !trimmed.includes('//')) {
    return trimmed;
  }
  return validateExternalUrl(trimmed);
};

module.exports = {
  TRENDING_CATEGORIES,
  DEFAULT_UPCOMING_COURSES_COVER,
  decodeHtmlEntities,
  sanitizePlainText,
  validateExternalUrl,
  validateCoverImageUrl,
  normalizeUrlForDedup,
  normalizeTitleForDedup,
  formatShortDate,
  estimateReadTime,
  getInitials,
  makeSlug,
  classifyTechCategory,
  extractTags
};
