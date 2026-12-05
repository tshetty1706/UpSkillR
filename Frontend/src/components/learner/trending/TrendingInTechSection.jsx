import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Flame,
  Clock,
  ArrowRight,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  ShieldCheck,
  Globe,
  RefreshCw,
  AlertCircle,
  Compass
} from 'lucide-react';
import { API_BASE } from '../../../config/api';
import './TrendingInTechSection.css';

const DEFAULT_UPCOMING_COURSES_COVER = '/assets/upcoming-courses-cover.jpg';
const SAFE_LOCAL_ASSET_PATH_RE = /^\/assets\/[a-zA-Z0-9_.\-/]+$/;

const resolveCoverImageUrl = (rawUrl, category) => {
  if (rawUrl && typeof rawUrl === 'string') {
    const trimmed = rawUrl.trim();
    if (
      SAFE_LOCAL_ASSET_PATH_RE.test(trimmed) &&
      !trimmed.includes('..') &&
      !trimmed.includes('//')
    ) {
      return trimmed;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // ignore malformed URL
    }
  }
  return category === 'Upcoming Courses' ? DEFAULT_UPCOMING_COURSES_COVER : null;
};

/**
 * Trending in Tech Section
 * Hybrid feed combining UpSkillR Admin Announcements with real-time Market Tech Trends fallback.
 */
export const TrendingInTechSection = ({
  items: propItems,
  categories: propCategories,
  categoryCounts: propCategoryCounts,
  loading: propLoading,
  error: propError,
  onRetry,
  onSelectAnnouncement,
  onExploreCourses
}) => {
  const isControlled = propItems !== undefined;
  const [selectedCategory, setSelectedCategory] = useState('All Updates');
  const [internalItems, setInternalItems] = useState([]);
  const [internalCategories, setInternalCategories] = useState(['All Updates']);
  const [internalCounts, setInternalCounts] = useState({ 'All Updates': 0 });
  const [internalLoading, setInternalLoading] = useState(!isControlled);
  const [internalError, setInternalError] = useState(null);
  const categoryScrollRef = useRef(null);

  const fetchStandaloneTrending = useCallback(async () => {
    setInternalLoading(true);
    setInternalError(null);
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const headers = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`${API_BASE}/learners/me/trending`, {
        headers,
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load trending updates.');
      }

      setInternalItems(Array.isArray(data.items) ? data.items : []);
      setInternalCategories(
        Array.isArray(data.categories) && data.categories.length > 0
          ? data.categories
          : ['All Updates']
      );
      setInternalCounts(data.categoryCounts || { 'All Updates': 0 });
    } catch (err) {
      setInternalError(err.message || 'Unable to load trending updates.');
    } finally {
      setInternalLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isControlled) return undefined;
    let active = true;

    const loadInitial = async () => {
      try {
        const token = sessionStorage.getItem('upskillr_token');
        const headers = token ? { Authorization: `Bearer ${token}` } : {};
        const res = await fetch(`${API_BASE}/learners/me/trending`, {
          headers,
          credentials: 'include'
        });
        const data = await res.json();
        if (!active) return;
        if (!res.ok || !data.success) {
          throw new Error(data.message || 'Failed to load trending updates.');
        }
        setInternalItems(Array.isArray(data.items) ? data.items : []);
        setInternalCategories(
          Array.isArray(data.categories) && data.categories.length > 0
            ? data.categories
            : ['All Updates']
        );
        setInternalCounts(data.categoryCounts || { 'All Updates': 0 });
        setInternalError(null);
      } catch (err) {
        if (active) {
          setInternalError(err.message || 'Unable to load trending updates.');
        }
      } finally {
        if (active) {
          setInternalLoading(false);
        }
      }
    };

    loadInitial();
    return () => {
      active = false;
    };
  }, [isControlled]);

  const items = isControlled ? propItems : internalItems;
  const rawCategories = useMemo(
    () =>
      isControlled
        ? (propCategories && propCategories.length > 0 ? propCategories : ['All Updates'])
        : internalCategories,
    [isControlled, propCategories, internalCategories]
  );
  const loading = isControlled ? Boolean(propLoading) : internalLoading;
  const error = isControlled ? propError : internalError;
  const handleRetry = isControlled ? onRetry : fetchStandaloneTrending;

  // Compute category counts dynamically from active items or backend map
  const categoryCounts = useMemo(() => {
    if (isControlled && propCategoryCounts) {
      return propCategoryCounts;
    }
    if (!isControlled && internalCounts) {
      return internalCounts;
    }
    const counts = { 'All Updates': items.length };
    items.forEach((item) => {
      if (item?.category) {
        counts[item.category] = (counts[item.category] || 0) + 1;
      }
    });
    return counts;
  }, [isControlled, propCategoryCounts, internalCounts, items]);

  // Show 'All Updates' plus categories that have at least 1 item (or the currently selected category)
  const visibleCategories = useMemo(() => {
    const unique = Array.from(new Set(['All Updates', ...rawCategories]));
    return unique.filter(
      (cat) => cat === 'All Updates' || cat === selectedCategory || (categoryCounts[cat] ?? 0) > 0
    );
  }, [rawCategories, categoryCounts, selectedCategory]);

  // Filtered announcements / market trends
  const filteredAnnouncements = useMemo(() => {
    if (selectedCategory === 'All Updates') {
      return items;
    }
    return items.filter((item) => item.category === selectedCategory);
  }, [items, selectedCategory]);

  const feedSummary = useMemo(() => {
    return { label: 'Feed', kind: 'sync' };
  }, [items, loading]);

  // Horizontal scroll handler for category tabs
  const scrollCategories = (direction) => {
    if (categoryScrollRef.current) {
      const scrollAmount = direction === 'left' ? -220 : 220;
      categoryScrollRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  return (
    <section className="trending-tech-section" aria-label="Trending in Tech">
      {/* 1. SECTION HEADER */}
      <div className="trending-section-header">
        <div className="trending-header-main">
          <div className="trending-badge-row">
            <span className="trending-indicator-pill">
              <Flame size={14} className="trending-flame-icon" />
              <span>TRENDING IN TECH</span>
            </span>
            <span className={`feed-source-summary-pill ${feedSummary.kind}`}>
              {feedSummary.kind === 'official' ? (
                <ShieldCheck size={13} />
              ) : (
                <Globe size={13} />
              )}
              <span>{feedSummary.label}</span>
            </span>
          </div>

          <h2 className="trending-section-title">Trending in Tech</h2>
          <p className="trending-section-subtitle">
            Stay updated with official platform announcements, upcoming courses, and real-time tech industry trends.
          </p>
        </div>

        {/* Optional Explore Shortcut */}
        {onExploreCourses && (
          <div className="trending-header-action">
            <button
              type="button"
              className="btn-explore-shortcut"
              onClick={onExploreCourses}
              title="Explore full published course catalog"
            >
              <Compass size={15} />
              <span>Explore Courses</span>
              <ArrowRight size={14} />
            </button>
          </div>
        )}
      </div>

      {/* 2. CATEGORY FILTERS (Horizontally Scrollable) */}
      <div className="trending-filter-bar-container">
        <button
          type="button"
          className="category-scroll-btn left"
          onClick={() => scrollCategories('left')}
          aria-label="Scroll categories left"
          title="Scroll categories left"
        >
          <ChevronLeft size={16} />
        </button>

        <div className="trending-categories-scroll" ref={categoryScrollRef} role="tablist">
          {visibleCategories.map((category) => {
            const isSelected = selectedCategory === category;
            const count = categoryCounts[category] ?? 0;

            return (
              <button
                key={category}
                type="button"
                role="tab"
                aria-selected={isSelected}
                className={`trending-category-pill ${isSelected ? 'active' : ''}`}
                onClick={() => setSelectedCategory(category)}
              >
                <span>{category}</span>
                <span className={`category-count-badge ${isSelected ? 'active' : ''}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="category-scroll-btn right"
          onClick={() => scrollCategories('right')}
          aria-label="Scroll categories right"
          title="Scroll categories right"
        >
          <ChevronRight size={16} />
        </button>
      </div>

      {/* 3. ANNOUNCEMENTS & MARKET TRENDS CARDS GRID */}
      {loading && items.length === 0 ? (
        <div className="trending-cards-grid" aria-busy="true" aria-label="Loading trending updates">
          {[0, 1, 2].map((idx) => (
            <div key={idx} className="trending-card trending-card-skeleton">
              <div className="skeleton-visual shimmer" />
              <div className="trending-card-body">
                <div className="skeleton-line title shimmer" />
                <div className="skeleton-line shimmer" />
                <div className="skeleton-line short shimmer" />
                <div className="skeleton-footer-row">
                  <div className="skeleton-avatar shimmer" />
                  <div className="skeleton-line mini shimmer" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : error && items.length === 0 ? (
        <div className="trending-empty-state trending-error-state" role="status">
          <div className="empty-icon-wrap error-icon">
            <AlertCircle size={30} />
          </div>
          <h3 className="empty-title">Unable to load trending updates</h3>
          <p className="empty-desc">
            {error}
          </p>
          {handleRetry && (
            <button
              type="button"
              className="btn-reset-filter"
              onClick={handleRetry}
            >
              <RefreshCw size={14} />
              <span>Retry</span>
            </button>
          )}
        </div>
      ) : filteredAnnouncements.length > 0 ? (
        <div className="trending-cards-grid">
          {filteredAnnouncements.map((announcement) => {
            const hasBadge = Boolean(announcement.badge);
            const isUpcoming = announcement.badge === 'UPCOMING';
            const isTrending = announcement.badge === 'TRENDING';
            const isNew = announcement.badge === 'NEW';
            const isExternalMarket = announcement.sourceType === 'market_trend' || Boolean(announcement.openExternal);
            const resolvedCoverImage = resolveCoverImageUrl(
              announcement.coverImage,
              announcement.category
            );
            const hasValidCover = Boolean(resolvedCoverImage);
            const publisherInitials =
              announcement.publisherAvatarInitials ||
              (isExternalMarket ? 'TN' : 'UA');
            const publisherName =
              announcement.publisherName ||
              (isExternalMarket ? 'Tech News' : 'UpSkillR Admin');

            return (
              <article
                key={announcement.id || announcement.slug}
                className={`trending-card ${announcement.isPinned ? 'is-pinned' : ''} ${
                  isExternalMarket ? 'is-market-trend' : 'is-official-announcement'
                }`}
                onClick={() => onSelectAnnouncement && onSelectAnnouncement(announcement)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectAnnouncement && onSelectAnnouncement(announcement);
                  }
                }}
                aria-label={`${isExternalMarket ? 'Market news' : 'Announcement'}: ${announcement.title}`}
              >
                {/* Card Visual Header / Cover Image */}
                <div className={`trending-card-visual ${hasValidCover ? '' : 'visual-fallback'}`}>
                  {hasValidCover && (
                    <img
                      src={resolvedCoverImage}
                      alt={announcement.title}
                      className="trending-card-img"
                      loading="lazy"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                        e.currentTarget.parentElement.classList.add('visual-fallback');
                      }}
                    />
                  )}
                  <div className="trending-card-visual-overlay" />

                  {/* Category Chip (Top-Left) */}
                  <div className="visual-top-chips">
                    <span className="card-category-chip">
                      {announcement.category}
                    </span>

                    {/* Status Badge (Top-Right) */}
                    {hasBadge && (
                      <span
                        className={`card-status-badge ${
                          isTrending ? 'trending' : isUpcoming ? 'upcoming' : 'new'
                        }`}
                      >
                        {isTrending && <Flame size={12} />}
                        {(isUpcoming || isNew) && <Sparkles size={12} />}
                        <span>{announcement.badge}</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Body */}
                <div className="trending-card-body">
                  <div className="trending-card-main-content">
                    {/* Distinct Attribution Pill */}
                    <div className="trending-source-attribution-row">
                      <span
                        className={`card-origin-pill ${
                          isExternalMarket ? 'origin-market' : 'origin-official'
                        }`}
                      >
                        {isExternalMarket ? <Globe size={11} /> : <ShieldCheck size={11} />}
                        <span>{isExternalMarket ? 'Market News' : 'UpSkillR Official'}</span>
                      </span>
                    </div>

                    {/* Title */}
                    <h3 className="trending-card-title" title={announcement.title}>
                      {announcement.title}
                    </h3>

                    {/* Description */}
                    <p className="trending-card-desc">
                      {announcement.description}
                    </p>

                    {/* Technology Tags */}
                    {Array.isArray(announcement.tags) && announcement.tags.length > 0 && (
                      <div className="trending-tags-row">
                        {announcement.tags.slice(0, 3).map((tag) => (
                          <span key={tag} className="tech-tag-pill">
                            #{tag}
                          </span>
                        ))}
                        {announcement.tags.length > 3 && (
                          <span className="tech-tag-pill more">
                            +{announcement.tags.length - 3}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Footer / Metadata */}
                  <div className="trending-card-footer">
                    <div className="trending-publisher-meta">
                      <div className={`publisher-avatar ${isExternalMarket ? 'market-avatar' : ''}`}>
                        <span>{publisherInitials}</span>
                      </div>
                      <div className="publisher-text-box">
                        <span className="publisher-name" title={publisherName}>
                          {publisherName}
                        </span>
                        <div className="publisher-sub-meta">
                          <span className="publish-date">{announcement.formattedDate}</span>
                          {announcement.readTime && (
                            <>
                              <span className="meta-separator">•</span>
                              <span className="read-time">{announcement.readTime}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Upcoming Launch Notice or Read More / External Button */}
                    <div className="card-action-container">
                      {announcement.upcomingDate ? (
                        <div className="upcoming-tag-indicator" title="Course in development">
                          <Clock size={12} />
                          <span>{announcement.upcomingDate}</span>
                        </div>
                      ) : null}

                      <button
                        type="button"
                        className="btn-read-more"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectAnnouncement && onSelectAnnouncement(announcement);
                        }}
                        aria-label={
                          isExternalMarket
                            ? `Open external article ${announcement.title}`
                            : `Read more about ${announcement.title}`
                        }
                      >
                        <span>{isExternalMarket ? 'Read Article' : 'Read More'}</span>
                        {isExternalMarket ? (
                          <ExternalLink size={13} className="read-more-arrow" />
                        ) : (
                          <ArrowRight size={14} className="read-more-arrow" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        /* Empty State */
        <div className="trending-empty-state">
          <div className="empty-icon-wrap">
            <Compass size={32} />
          </div>
          <h3 className="empty-title">
            {items.length === 0
              ? 'No trending updates available right now'
              : 'No updates in this category'}
          </h3>
          <p className="empty-desc">
            {items.length === 0
              ? 'Platform announcements and live technology news will appear here automatically once available.'
              : `No updates matched "${selectedCategory}". Switch back to view all current updates.`}
          </p>
          {selectedCategory !== 'All Updates' ? (
            <button
              type="button"
              className="btn-reset-filter"
              onClick={() => setSelectedCategory('All Updates')}
            >
              Show All Updates ({categoryCounts['All Updates'] || 0})
            </button>
          ) : (
            onExploreCourses && (
              <button
                type="button"
                className="btn-reset-filter"
                onClick={onExploreCourses}
              >
                Explore Courses
              </button>
            )
          )}
        </div>
      )}
    </section>
  );
};

export default TrendingInTechSection;
