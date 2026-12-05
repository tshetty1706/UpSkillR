import { useEffect, useMemo } from 'react';
import {
  ArrowLeft,
  Calendar,
  Clock,
  Sparkles,
  Flame,
  Share2,
  CheckCircle2,
  Compass,
  ArrowRight,
  ExternalLink,
  Globe,
  ShieldCheck
} from 'lucide-react';
import { useToast } from '../../../context/ToastContext';
import './AnnouncementDetailsView.css';

const DEFAULT_UPCOMING_COURSES_COVER = '/assets/upcoming-courses-cover.jpg';
const SAFE_LOCAL_ASSET_PATH_RE = /^\/assets\/[a-zA-Z0-9_.\-/]+$/;

const getSafeSourceUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
};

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
    const httpUrl = getSafeSourceUrl(trimmed);
    if (httpUrl) return httpUrl;
  }
  return category === 'Upcoming Courses' ? DEFAULT_UPCOMING_COURSES_COVER : null;
};

/**
 * AnnouncementDetailsView Component
 * Dedicated full details page/view for a single platform announcement or tech trend.
 */
export const AnnouncementDetailsView = ({
  announcement,
  relatedItems = [],
  loading = false,
  onBack,
  onSelectAnnouncement,
  onExploreCourses
}) => {
  const { toast } = useToast();

  // Scroll to top upon mounting or when announcement changes
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [announcement?.id, announcement?.slug]);

  // Compute up to 3 related items unconditionally before early returns
  const relatedAnnouncements = useMemo(() => {
    if (!announcement || !Array.isArray(relatedItems)) return [];
    const currentKey = announcement.id || announcement.slug;
    return relatedItems
      .filter((a) => (a.id || a.slug) !== currentKey)
      .slice(0, 3);
  }, [announcement, relatedItems]);

  if (loading && !announcement) {
    return (
      <div className="announcement-not-found-view">
        <div className="not-found-box">
          <h2>Loading Announcement...</h2>
          <p>Fetching the latest update details from UpSkillR.</p>
        </div>
      </div>
    );
  }

  // Fallback if announcement not found
  if (!announcement) {
    return (
      <div className="announcement-not-found-view">
        <div className="not-found-box">
          <h2>Announcement Not Found</h2>
          <p>The announcement you requested may have been archived or moved.</p>
          <button type="button" className="btn-back-to-dashboard" onClick={onBack}>
            <ArrowLeft size={16} />
            <span>Back to Dashboard</span>
          </button>
        </div>
      </div>
    );
  }

  const isTrending = announcement.badge === 'TRENDING';
  const isUpcoming = announcement.badge === 'UPCOMING';
  const isNew = announcement.badge === 'NEW';
  const isMarketTrend = announcement.sourceType === 'market_trend';
  const safeExternalUrl = getSafeSourceUrl(announcement.sourceUrl);
  const publisherInitials =
    announcement.publisherAvatarInitials || (isMarketTrend ? 'TN' : 'UA');

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      toast.success('🔗 Link copied to clipboard!');
    } else {
      toast.info('Share URL: ' + window.location.href);
    }
  };

  return (
    <article className="announcement-details-root" aria-label={`Announcement: ${announcement.title}`}>
      {/* 1. TOP NAVIGATION / BREADCRUMB HEADER */}
      <div className="announcement-nav-bar">
        <button
          type="button"
          className="btn-back-breadcrumb"
          onClick={onBack}
          aria-label="Back to Dashboard"
        >
          <ArrowLeft size={16} />
          <span>Back to Dashboard</span>
        </button>

        <nav className="announcement-breadcrumbs" aria-label="Breadcrumb">
          <span className="crumb-link" onClick={onBack}>Dashboard</span>
          <span className="crumb-sep">/</span>
          <span className="crumb-link" onClick={onBack}>Trending in Tech</span>
          <span className="crumb-sep">/</span>
          <span className="crumb-active">{announcement.category}</span>
        </nav>

        <div className="announcement-nav-actions">
          <button
            type="button"
            className="btn-nav-action"
            onClick={handleShare}
            title="Share Announcement"
            aria-label="Share announcement"
          >
            <Share2 size={16} />
            <span className="action-text">Share</span>
          </button>
        </div>
      </div>

      {/* 2. ANNOUNCEMENT HERO / HEADER */}
      <header className="announcement-header">
        <div className="header-chips-row">
          <span className="announcement-category-pill">
            {announcement.category}
          </span>

          {announcement.badge && (
            <span
              className={`announcement-badge-pill ${
                isTrending ? 'trending' : isUpcoming ? 'upcoming' : 'new'
              }`}
            >
              {isTrending && <Flame size={13} />}
              {isUpcoming && <Sparkles size={13} />}
              {isNew && <Sparkles size={13} />}
              <span>{announcement.badge}</span>
            </span>
          )}

          <span className={`announcement-platform-tag ${isMarketTrend ? 'market-source' : 'official-source'}`}>
            {isMarketTrend ? <Globe size={12} /> : <ShieldCheck size={12} />}
            <span>
              {isMarketTrend
                ? 'External Tech News'
                : 'UpSkillR Official Announcement'}
            </span>
          </span>
        </div>

        <h1 className="announcement-hero-title">{announcement.title}</h1>

        {/* Publisher & Meta Row */}
        <div className="announcement-meta-bar">
          <div className="author-card">
            <div className="author-avatar">
              <span>{publisherInitials}</span>
            </div>
            <div className="author-details">
              <span className="author-name">
                {announcement.publisherName || (isMarketTrend ? 'Tech News' : 'UpSkillR Admin')}
              </span>
              <span className="author-role">
                {announcement.publisherRole ||
                  (isMarketTrend ? 'Industry Publication' : 'UpSkillR Administration')}
              </span>
            </div>
          </div>

          <div className="announcement-meta-chips">
            <div className="meta-chip">
              <Calendar size={14} />
              <span>{announcement.formattedDate}</span>
            </div>
            {announcement.readTime && (
              <div className="meta-chip">
                <Clock size={14} />
                <span>{announcement.readTime}</span>
              </div>
            )}
            {announcement.upcomingDate && (
              <div className="meta-chip highlight-upcoming">
                <Sparkles size={14} />
                <span>Status: {announcement.upcomingDate}</span>
              </div>
            )}
            {isMarketTrend && safeExternalUrl && (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="meta-chip external-source-link"
              >
                <span>Read Original Article</span>
                <ExternalLink size={13} />
              </a>
            )}
          </div>
        </div>
      </header>

      {/* 3. COVER IMAGE BANNER */}
      {(() => {
        const heroCover = resolveCoverImageUrl(announcement.coverImage, announcement.category);
        if (!heroCover) return null;
        return (
          <div className="announcement-cover-container">
            <img
              src={heroCover}
              alt={announcement.title}
              className="announcement-cover-image"
            />
          </div>
        );
      })()}

      {/* 4. MAIN ARTICLE CONTENT BODY */}
      <div className="announcement-content-container">
        {/* Intro Paragraph */}
        {announcement.content?.intro && (
          <p className="article-intro-text">
            {announcement.content.intro}
          </p>
        )}

        {/* Content Sections */}
        {Array.isArray(announcement.content?.sections) &&
          announcement.content.sections.map((section, idx) => (
            <section key={idx} className="article-section-block">
              {section.heading && (
                <h2 className="article-section-heading">{section.heading}</h2>
              )}

              {section.body && (
                <p className="article-body-p">{section.body}</p>
              )}

              {Array.isArray(section.bullets) && section.bullets.length > 0 && (
                <ul className="article-bullets-list">
                  {section.bullets.map((bullet, bIdx) => (
                    <li key={bIdx} className="article-bullet-item">
                      <span className="bullet-dot" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}

        {/* Key Takeaways Callout Card */}
        {Array.isArray(announcement.content?.keyTakeaways) &&
          announcement.content.keyTakeaways.length > 0 && (
            <div className="key-takeaways-callout">
              <div className="takeaways-header">
                <CheckCircle2 size={20} className="takeaways-icon" />
                <h3 className="takeaways-title">Key Takeaways for Learners</h3>
              </div>
              <ul className="takeaways-list">
                {announcement.content.keyTakeaways.map((point, kIdx) => (
                  <li key={kIdx} className="takeaways-item">
                    <span className="takeaways-check">✓</span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

        {/* Upcoming Course Spotlight Card (If Category is Upcoming Courses) */}
        {announcement.category === 'Upcoming Courses' && (
          <div className="upcoming-course-spotlight">
            <div className="spotlight-left">
              <span className="spotlight-badge">
                <Sparkles size={13} />
                <span>Curriculum in Active Development</span>
              </span>
              <h3 className="spotlight-title">Ready to level up your technical depth?</h3>
              <p className="spotlight-desc">
                This course is currently undergoing curriculum review and code sandbox verification by UpSkillR instructors. In the meantime, continue sharpening your skills in our live courses.
              </p>
            </div>
            {onExploreCourses && (
              <div className="spotlight-right">
                <button
                  type="button"
                  className="btn-spotlight-explore"
                  onClick={onExploreCourses}
                >
                  <Compass size={16} />
                  <span>Explore Live Courses</span>
                  <ArrowRight size={15} />
                </button>
              </div>
            )}
          </div>
        )}

        {/* Technology Tags Bar */}
        {Array.isArray(announcement.tags) && announcement.tags.length > 0 && (
          <div className="article-tags-container">
            <span className="tags-label">Related Technologies:</span>
            <div className="tags-pills-wrap">
              {announcement.tags.map((tag) => (
                <span key={tag} className="article-tech-pill">
                  #{tag}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 5. RELATED ANNOUNCEMENTS FOOTER */}
      {relatedAnnouncements.length > 0 && (
        <section className="related-announcements-section">
          <div className="related-header">
            <h3 className="related-title">More in Trending in Tech</h3>
            <button
              type="button"
              className="btn-back-link"
              onClick={onBack}
            >
              <span>Back to all announcements</span>
              <ArrowRight size={14} />
            </button>
          </div>

          <div className="related-cards-grid">
            {relatedAnnouncements.map((rel) => {
              const relCoverUrl = resolveCoverImageUrl(rel.coverImage, rel.category);
              const relHasCover = Boolean(relCoverUrl);
              const relIsExternal = rel.sourceType === 'market_trend' || Boolean(rel.openExternal);
              return (
                <div
                  key={rel.id || rel.slug}
                  className="related-card"
                  onClick={() => onSelectAnnouncement && onSelectAnnouncement(rel)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectAnnouncement && onSelectAnnouncement(rel);
                    }
                  }}
                >
                  <div className={`related-card-img-wrap ${relHasCover ? '' : 'visual-fallback'}`}>
                    {relHasCover && (
                      <img
                        src={relCoverUrl}
                        alt={rel.title}
                        loading="lazy"
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                          e.currentTarget.parentElement.classList.add('visual-fallback');
                        }}
                      />
                    )}
                    <span className="related-category-chip">{rel.category}</span>
                  </div>
                  <div className="related-card-info">
                    <h4 className="related-card-title">{rel.title}</h4>
                    <p className="related-card-desc">{rel.description}</p>
                    <span className="related-read-more">
                      <span>{relIsExternal ? 'Open Article' : 'Read Article'}</span>
                      {relIsExternal ? <ExternalLink size={12} /> : <ArrowRight size={12} />}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 6. BOTTOM BACK BUTTON */}
      <div className="announcement-bottom-nav">
        <button
          type="button"
          className="btn-bottom-back"
          onClick={onBack}
          aria-label="Back to Dashboard"
        >
          <ArrowLeft size={16} />
          <span>Back to Dashboard</span>
        </button>
      </div>
    </article>
  );
};

export default AnnouncementDetailsView;
