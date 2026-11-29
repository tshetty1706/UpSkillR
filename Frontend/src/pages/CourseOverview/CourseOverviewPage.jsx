import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  FileText,
  Globe,
  HelpCircle,
  Layers,
  Lock,
  PlayCircle,
  Sparkles,
  Star,
  Target,
  Users,
  AlertCircle,
  RefreshCw,
  ArrowRight
} from 'lucide-react';
import { Avatar } from '../../components/common/Avatar/Avatar';
import { CourseThumbnail } from '../../components/common/CourseThumbnail';
import { useToast } from '../../context/ToastContext';
import { useNavigationLoading, usePageLoading } from '../../context/useNavigationLoading';
import { API_BASE } from '../../config/api';
import { getCourseReturnUrl, getCourseReturnLabel, navigateTo } from '../../utils/navigationHelper';
import { getReviewerDisplayName, getReviewerAvatar } from '../../utils/reviewerDisplay';
import { isCourseCertificateEnabled } from '../../utils/courseCertificate';
import './CourseOverviewPage.css';

const MODULE_BREAKDOWN_TABS = new Set(['notices', 'qa', 'reviews', 'assessments', 'leaderboard']);

export const CourseOverviewPage = ({ courseId, user }) => {
  const { toast } = useToast();
  const navLoading = useNavigationLoading();

  const [course, setCourse] = useState(null);
  const [overview, setOverview] = useState(null);
  const [instructor, setInstructor] = useState(null);
  const [stats, setStats] = useState({ totalEnrolments: 0, averageRating: 0, reviewCount: 0 });
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [progressPercentage, setProgressPercentage] = useState(0);
  const [enrolling, setEnrolling] = useState(false);
  const [expandedModules, setExpandedModules] = useState({});
  const [expandedFaqs, setExpandedFaqs] = useState({});

  usePageLoading(loading);

  const token = typeof window !== 'undefined' ? sessionStorage.getItem('upskillr_token') : null;
  const isLearner = user?.role === 'learner' || (!user?.role && Boolean(token));

  const loadOverviewRequest = useCallback(async (isCancelled = () => false) => {
    if (!courseId) return;
    try {
      const overviewRes = await fetch(`${API_BASE}/courses/public/${courseId}/overview`);
      const overviewData = await overviewRes.json();
      if (isCancelled()) return;

      if (!overviewRes.ok || !overviewData.success || !overviewData.course) {
        setError(overviewData.message || 'Course not found or currently unavailable.');
        setLoading(false);
        return;
      }

      const loadedCourse = overviewData.course;
      setCourse(loadedCourse);
      setOverview(overviewData.overview || {});
      setInstructor(overviewData.instructor || loadedCourse.instructor || null);
      setStats(overviewData.stats || {
        totalEnrolments: loadedCourse.learnersCount || 0,
        averageRating: loadedCourse.rating || 0,
        reviewCount: loadedCourse.reviewCount || 0
      });
      setReviews(Array.isArray(overviewData.reviews) ? overviewData.reviews : []);

      // Expand first module preview by default for clarity
      if (Array.isArray(loadedCourse.modules) && loadedCourse.modules.length > 0 && loadedCourse.modules[0]?._id) {
        setExpandedModules({ [loadedCourse.modules[0]._id]: true });
      }

      // Check enrollment status strictly on backend if user has learner session
      let enrolledStatus = false;
      const activeToken = sessionStorage.getItem('upskillr_token');
      if (activeToken && (!user || user.role === 'learner')) {
        try {
          const progRes = await fetch(`${API_BASE}/courses/${courseId}/progress`, {
            headers: { Authorization: `Bearer ${activeToken}` },
            credentials: 'include'
          });
          if (!isCancelled() && progRes.ok) {
            const progData = await progRes.json();
            if (progData.success) {
              enrolledStatus = true;
              setProgressPercentage(Number(progData.progressPercentage || 0));
            }
          }
        } catch {
          // Non-enrolled or network glitch keeps overview view safely
        }
      }

      if (isCancelled()) return;
      setIsEnrolled(enrolledStatus);

      // Backward-compatible redirect for notification deep-links (e.g. ?tab=notices / ?tab=assessments)
      const params = new URLSearchParams(window.location.search);
      const deepTab = (params.get('tab') || '').toLowerCase();
      if (enrolledStatus && MODULE_BREAKDOWN_TABS.has(deepTab)) {
        const target = `/learner/courses/${courseId}?tab=${encodeURIComponent(deepTab)}`;
        window.history.replaceState({}, '', target);
        window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: target } }));
        return;
      }
    } catch (err) {
      if (isCancelled()) return;
      console.error('Failed to load course overview:', err);
      setError('Unable to load course overview right now. Please try again.');
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  }, [courseId, user]);

  const fetchOverviewData = useCallback(() => {
    setLoading(true);
    setError('');
    loadOverviewRequest();
  }, [loadOverviewRequest]);

  useEffect(() => {
    let cancelled = false;
    const timerId = setTimeout(() => {
      if (!cancelled) {
        loadOverviewRequest(() => cancelled);
      }
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [loadOverviewRequest]);

  const handleBack = () => {
    const fallbackUrl = user?.role === 'learner' ? '/learner/my-learning' : '/explore';
    const returnUrl = getCourseReturnUrl(fallbackUrl);
    navLoading?.beginNavigation(returnUrl);
    navigateTo(returnUrl);
  };

  const handleOpenModuleBreakdown = () => {
    const targetPath = `/learner/courses/${courseId}`;
    navLoading?.beginNavigation(targetPath);
    navigateTo(targetPath);
  };

  const handleGoToMyLearning = (preferredTab) => {
    const tab = preferredTab || (progressPercentage >= 100 ? 'completed' : progressPercentage > 0 ? 'enrolled' : 'not_started');
    const targetPath = `/learner/my-learning?tab=${tab}`;
    navLoading?.beginNavigation(targetPath);
    navigateTo(targetPath);
  };

  const handleEnrollNow = async () => {
    const activeToken = sessionStorage.getItem('upskillr_token');

    if (!activeToken) {
      sessionStorage.setItem('upskillr_redirect_after_login', `/courses/${courseId}`);
      toast.info('Please sign in to your learner account to enroll in this course.');
      navigateTo('/login');
      return;
    }

    if (user && user.role && user.role !== 'learner') {
      toast.warning('Only learner accounts can enroll in courses.');
      return;
    }

    if (isEnrolled) {
      handleOpenModuleBreakdown();
      return;
    }

    setEnrolling(true);
    try {
      const res = await fetch(`${API_BASE}/courses/enrol`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeToken}`
        },
        credentials: 'include',
        body: JSON.stringify({ courseId })
      });

      const data = await res.json();

      if (res.status === 401) {
        sessionStorage.setItem('upskillr_redirect_after_login', `/courses/${courseId}`);
        toast.info('Your session expired. Please sign in again to enroll.');
        navigateTo('/login');
        return;
      }

      if (!res.ok || !data.success) {
        toast.error(data.message || 'Unable to complete enrollment. Please try again.');
        return;
      }

      setIsEnrolled(true);
      const alreadyEnrolled = res.status === 200;
      const enrolledProgress = Number(data.enrolment?.progressPercentage || 0);
      setProgressPercentage(enrolledProgress);
      window.dispatchEvent(new Event('upskillr_points_updated'));

      if (alreadyEnrolled) {
        toast.success('You are already enrolled in this course.');
      } else {
        toast.success(`Enrolled successfully in ${course?.title || 'course'}! Added to My Learning.`);
      }

      const targetTab = enrolledProgress >= 100 ? 'completed' : enrolledProgress > 0 ? 'enrolled' : 'not_started';
      const targetPath = `/learner/my-learning?tab=${targetTab}`;
      navLoading?.beginNavigation(targetPath);
      navigateTo(targetPath);
    } catch (err) {
      console.error('Course enrollment error:', err);
      toast.error('Network error while enrolling. Please try again.');
    } finally {
      setEnrolling(false);
    }
  };

  const toggleModule = (modId) => {
    setExpandedModules((prev) => ({ ...prev, [modId]: !prev[modId] }));
  };

  const toggleFaq = (idx) => {
    setExpandedFaqs((prev) => ({ ...prev, [idx]: !prev[idx] }));
  };

  const learningOutcomes = useMemo(() => {
    const items = overview?.learningOutcomes || overview?.whatYouWillLearn || course?.learningOutcomes || course?.whatYouWillLearn || [];
    return Array.isArray(items) ? items.filter(Boolean) : [];
  }, [overview, course]);

  const prerequisites = useMemo(() => {
    const items = overview?.prerequisites || course?.prerequisites || [];
    return Array.isArray(items) ? items.filter(Boolean) : [];
  }, [overview, course]);

  const skillsGained = useMemo(() => {
    const items = overview?.skills || course?.skills || course?.tags || [];
    return Array.isArray(items) ? items.filter(Boolean) : [];
  }, [overview, course]);

  const targetAudience = useMemo(() => {
    const items = overview?.targetAudience || course?.targetAudience || [];
    return Array.isArray(items) ? items.filter(Boolean) : [];
  }, [overview, course]);

  const faqs = useMemo(() => {
    const items = overview?.faqs || [];
    return Array.isArray(items) ? items.filter((f) => f && (f.question || f.answer)) : [];
  }, [overview]);

  const modulesList = Array.isArray(course?.modules) ? course.modules : [];
  const totalLessonsCount = course?.lessonsCount ?? modulesList.reduce((acc, m) => acc + (m.lessons?.length || 0), 0);
  const certificateEnabled = isCourseCertificateEnabled(course);
  const averageRating = Number(stats?.averageRating ?? course?.rating ?? 0);
  const reviewCount = Number(stats?.reviewCount ?? course?.reviewCount ?? reviews.length ?? 0);
  const learnersCount = Number(stats?.totalEnrolments ?? course?.learnersCount ?? 0);
  const durationLabel = course?.formattedDuration || course?.duration || overview?.duration || 'Self-paced';
  const instructorName = instructor?.fullName || instructor?.name || course?.instructorName || 'UpSkillr Instructor';
  const instructorDesignation = instructor?.designation || course?.instructorDesignation || 'Subject Matter Expert';
  const instructorBio = instructor?.bio || '';
  const instructorAvatar = instructor?.avatar || course?.instructorAvatar;

  if (loading) {
    return (
      <div className="course-overview-page">
        <div className="course-overview-top-nav">
          <div className="co-nav-inner">
            <span className="co-skeleton-bar" style={{ width: '160px', height: '20px' }} />
          </div>
        </div>
        <div className="co-container">
          <div className="overview-loading-hero-skeleton">
            <div className="skeleton-left">
              <div className="skeleton-pill" />
              <div className="skeleton-title" />
              <div className="skeleton-desc" />
              <div className="skeleton-desc short" />
              <div className="skeleton-meta-row">
                <div className="skeleton-meta" />
                <div className="skeleton-meta" />
                <div className="skeleton-meta" />
              </div>
            </div>
            <div className="skeleton-right">
              <div className="skeleton-card" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (error || !course) {
    return (
      <div className="course-overview-page">
        <div className="course-overview-top-nav">
          <div className="co-nav-inner">
            <button type="button" className="overview-back-btn" onClick={handleBack}>
              <ArrowLeft size={16} />
              <span>{getCourseReturnLabel(user?.role || 'guest')}</span>
            </button>
          </div>
        </div>
        <div className="co-container">
          <div className="error-container-box">
            <div className="error-icon-wrap">
              <AlertCircle size={28} />
            </div>
            <h2>Course Overview Unavailable</h2>
            <p>{error || 'This course could not be found or has not been published yet.'}</p>
            <div className="error-actions-row">
              <button type="button" className="btn btn-primary btn-co-primary" onClick={fetchOverviewData}>
                <RefreshCw size={16} />
                <span>Retry</span>
              </button>
              <button type="button" className="btn btn-outline btn-co-secondary" onClick={handleBack}>
                <ArrowLeft size={16} />
                <span>{getCourseReturnLabel(user?.role || 'guest')}</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="course-overview-page">
      {/* Top Return & Breadcrumb Bar */}
      <div className="course-overview-top-nav">
        <div className="co-nav-inner">
          <button type="button" className="overview-back-btn" onClick={handleBack}>
            <ArrowLeft size={16} />
            <span>{getCourseReturnLabel(user?.role || 'guest')}</span>
          </button>
          <div className="overview-breadcrumb" aria-label="Breadcrumb">
            <span>Courses</span>
            <ChevronRight size={14} className="bc-sep" />
            {course.category && (
              <>
                <span>{course.category}</span>
                <ChevronRight size={14} className="bc-sep" />
              </>
            )}
            <span className="bc-current">{course.title}</span>
          </div>
        </div>
      </div>

      {/* Hero Overview Banner */}
      <section className="co-hero-section upskillr-course-hero-surface" aria-label="Course Overview Hero">
        <div className="co-container">
          <div className="co-hero-grid">
            <div className="co-hero-main">
              <div className="co-badge-row">
                {course.category && <span className="co-badge co-badge--category">{course.category}</span>}
                {course.skillLevel && <span className="co-badge co-badge--level">{course.skillLevel}</span>}
                {certificateEnabled && (
                  <span className="co-badge co-badge--cert">
                    <Award size={14} />
                    Certificate Included
                  </span>
                )}
                {isEnrolled && (
                  <span className="co-badge co-badge--enrolled">
                    <CheckCircle2 size={14} />
                    Enrolled{progressPercentage > 0 ? ` · ${Math.round(progressPercentage)}%` : ''}
                  </span>
                )}
              </div>

              <h1 className="co-hero-title">{course.title}</h1>
              {(overview?.tagline || course.subtitle) && (
                <p className="co-hero-tagline">{overview?.tagline || course.subtitle}</p>
              )}
              <p className="co-hero-summary">
                {overview?.summary || course.description || 'Explore structured lessons, hands-on insights, and practical skills curated for learners.'}
              </p>

              <div className="co-stats-bar">
                <div className="co-stat-pill">
                  <Star size={16} className="co-star-filled" />
                  <strong>{averageRating > 0 ? averageRating.toFixed(1) : 'New'}</strong>
                  <span>({reviewCount} {reviewCount === 1 ? 'review' : 'reviews'})</span>
                </div>
                <div className="co-stat-pill">
                  <Users size={16} />
                  <strong>{learnersCount.toLocaleString()}</strong>
                  <span>{learnersCount === 1 ? 'learner enrolled' : 'learners enrolled'}</span>
                </div>
                <div className="co-stat-pill">
                  <Clock size={16} />
                  <span>{durationLabel}</span>
                </div>
                {course.language && (
                  <div className="co-stat-pill">
                    <Globe size={16} />
                    <span>{course.language}</span>
                  </div>
                )}
              </div>

              <div className="co-hero-instructor-inline">
                <Avatar src={instructorAvatar} name={instructorName} size="md" />
                <div>
                  <span className="co-created-label">Created by</span>
                  <div className="co-instructor-inline-name">
                    <strong>{instructorName}</strong>
                    {instructorDesignation && <span className="co-instructor-role">· {instructorDesignation}</span>}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Enrollment Summary Card (top aligned with hero pills, contained within hero) */}
            <aside className="co-enroll-card" aria-label="Course enrollment card">
              <div className="co-card-thumb-wrap">
                <CourseThumbnail src={course.thumbnail} alt={course.title} className="co-card-thumb" />
                {!isEnrolled && (
                  <div className="co-preview-chip">
                    <BookOpen size={13} />
                    <span>Course Overview</span>
                  </div>
                )}
              </div>

              <div className="co-enroll-card-body">
                <div className="co-price-row">
                  <span className="co-price-badge">
                    {course.price && Number(course.price) > 0 ? `$${course.price}` : 'Free Enrollment'}
                  </span>
                  {isEnrolled && (
                    <span className="co-enrolled-tag">
                      <CheckCircle2 size={14} /> Enrolled
                    </span>
                  )}
                </div>

                {isEnrolled ? (
                  <div className="co-action-stack">
                    <button
                      type="button"
                      className="btn btn-primary btn-co-cta-primary"
                      onClick={handleOpenModuleBreakdown}
                    >
                      <PlayCircle size={18} />
                      <span>{progressPercentage > 0 ? 'Continue Learning' : 'Start Learning'}</span>
                      <ArrowRight size={16} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-co-cta-secondary"
                      onClick={() => handleGoToMyLearning()}
                    >
                      <span>Go to My Learning</span>
                    </button>
                    {progressPercentage > 0 && (
                      <div className="co-mini-progress">
                        <div className="co-mini-progress-header">
                          <span>Course Progress</span>
                          <strong>{Math.round(progressPercentage)}%</strong>
                        </div>
                        <div className="co-mini-progress-track">
                          <div className="co-mini-progress-fill" style={{ width: `${Math.min(100, Math.max(0, progressPercentage))}%` }} />
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="co-action-stack">
                    <button
                      type="button"
                      className="btn btn-primary btn-co-cta-primary"
                      onClick={handleEnrollNow}
                      disabled={enrolling}
                    >
                      <Sparkles size={18} />
                      <span>{enrolling ? 'Enrolling...' : 'Enroll Now'}</span>
                    </button>
                    <p className="co-enroll-note">
                      {isLearner
                        ? 'Enroll to unlock interactive modules, lessons, quizzes, and progress tracking.'
                        : 'Sign in as a learner to enroll and unlock course modules and lessons.'}
                    </p>
                  </div>
                )}

                <ul className="co-includes-list">
                  <li>
                    <Layers size={16} />
                    <span>{modulesList.length} {modulesList.length === 1 ? 'Module' : 'Modules'} · {totalLessonsCount} {totalLessonsCount === 1 ? 'Lesson' : 'Lessons'}</span>
                  </li>
                  <li>
                    <Clock size={16} />
                    <span>Duration: {durationLabel}</span>
                  </li>
                  {Number(course.assessmentCount) > 0 && (
                    <li>
                      <FileText size={16} />
                      <span>{course.assessmentCount} Course {course.assessmentCount === 1 ? 'Assessment' : 'Assessments'}</span>
                    </li>
                  )}
                  {certificateEnabled && (
                    <li>
                      <Award size={16} />
                      <span>Certificate upon completion</span>
                    </li>
                  )}
                </ul>
              </div>
            </aside>
          </div>
        </div>
      </section>

      {/* Main Content Body */}
      <main className="co-container co-main-body">
        <div className="co-content-column">
          {/* Course Description */}
          {(course.fullDescription || course.description || overview?.summary) && (
            <section className="co-section-card">
              <h2 className="co-section-title">About This Course</h2>
              <div className="co-description-text">
                {(course.fullDescription || course.description || overview?.summary || '')
                  .split('\n')
                  .filter(Boolean)
                  .map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}
              </div>
            </section>
          )}

          {/* What You Will Learn */}
          {learningOutcomes.length > 0 && (
            <section className="co-section-card">
              <h2 className="co-section-title">What You Will Learn</h2>
              <div className="co-outcomes-grid">
                {learningOutcomes.map((item, idx) => (
                  <div key={idx} className="co-outcome-item">
                    <CheckCircle2 size={18} className="co-outcome-icon" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Skills & Prerequisites */}
          {(skillsGained.length > 0 || prerequisites.length > 0 || targetAudience.length > 0) && (
            <section className="co-section-card">
              {skillsGained.length > 0 && (
                <div className="co-subsection">
                  <h2 className="co-section-title">Skills You Will Gain</h2>
                  <div className="co-skills-wrap">
                    {skillsGained.map((skill, idx) => (
                      <span key={idx} className="co-skill-chip">{skill}</span>
                    ))}
                  </div>
                </div>
              )}

              {prerequisites.length > 0 && (
                <div className="co-subsection">
                  <h3 className="co-subtitle">Prerequisites</h3>
                  <ul className="co-bullet-list">
                    {prerequisites.map((pre, idx) => (
                      <li key={idx}>
                        <Target size={15} />
                        <span>{pre}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {targetAudience.length > 0 && (
                <div className="co-subsection">
                  <h3 className="co-subtitle">Who This Course Is For</h3>
                  <ul className="co-bullet-list">
                    {targetAudience.map((aud, idx) => (
                      <li key={idx}>
                        <Users size={15} />
                        <span>{aud}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}

          {/* Non-Interactive Curriculum Overview Preview */}
          <section className="co-section-card">
            <div className="co-syllabus-header">
              <div>
                <h2 className="co-section-title">Course Curriculum Overview</h2>
                <p className="co-syllabus-meta">
                  {modulesList.length} {modulesList.length === 1 ? 'Module' : 'Modules'} · {totalLessonsCount} {totalLessonsCount === 1 ? 'Lesson' : 'Lessons'} · {durationLabel}
                </p>
              </div>
              {!isEnrolled && (
                <span className="co-preview-lock-note">
                  <Lock size={14} />
                  Enroll to unlock interactive lessons
                </span>
              )}
            </div>

            {modulesList.length === 0 ? (
              <p className="co-empty-muted">Curriculum outline is being updated by the instructor.</p>
            ) : (
              <div className="co-accordion-list">
                {modulesList.map((mod, mIdx) => {
                  const modId = mod._id || `mod-${mIdx}`;
                  const isOpen = Boolean(expandedModules[modId]);
                  const modLessons = Array.isArray(mod.lessons) ? mod.lessons : [];
                  return (
                    <div key={modId} className="co-accordion-item">
                      <button
                        type="button"
                        className="co-accordion-trigger"
                        aria-expanded={isOpen}
                        onClick={() => toggleModule(modId)}
                      >
                        <div className="co-accordion-title-group">
                          <ChevronDown size={18} className={`co-chevron ${isOpen ? 'rotated' : ''}`} />
                          <div>
                            <span className="co-module-label">Module {mIdx + 1}</span>
                            <h3 className="co-module-title">{mod.title}</h3>
                          </div>
                        </div>
                        <span className="co-module-count">
                          {modLessons.length} {modLessons.length === 1 ? 'Lesson' : 'Lessons'}
                        </span>
                      </button>

                      {isOpen && (
                        <div className="co-accordion-panel">
                          {mod.description && <p className="co-module-desc">{mod.description}</p>}
                          {modLessons.length > 0 ? (
                            <ul className="co-lesson-preview-list">
                              {modLessons.map((les, lIdx) => (
                                <li key={les._id || `les-${lIdx}`} className="co-lesson-preview-item">
                                  <div className="co-lesson-left">
                                    {isEnrolled ? (
                                      <BookOpen size={15} className="co-lesson-icon unlocked" />
                                    ) : (
                                      <Lock size={15} className="co-lesson-icon locked" />
                                    )}
                                    <span>{les.title}</span>
                                  </div>
                                  {les.duration && <span className="co-lesson-duration">{les.duration}</span>}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="co-empty-muted">No lessons listed in this module yet.</p>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Instructor Profile Section */}
          <section className="co-section-card">
            <h2 className="co-section-title">Your Instructor</h2>
            <div className="co-instructor-box">
              <Avatar src={instructorAvatar} name={instructorName} size="xl" />
              <div className="co-instructor-details">
                <h3>{instructorName}</h3>
                <p className="co-instructor-desig">{instructorDesignation}</p>
                {instructorBio ? (
                  <p className="co-instructor-bio">{instructorBio}</p>
                ) : (
                  <p className="co-instructor-bio">Experienced instructor sharing practical knowledge and structured guidance on UpSkillr.</p>
                )}
              </div>
            </div>
          </section>

          {/* Learner Reviews */}
          <section className="co-section-card">
            <div className="co-reviews-header">
              <h2 className="co-section-title">Learner Reviews</h2>
              <div className="co-rating-summary">
                <Star size={18} className="co-star-filled" />
                <strong>{averageRating > 0 ? averageRating.toFixed(1) : 'No ratings yet'}</strong>
                {reviewCount > 0 && <span>({reviewCount} {reviewCount === 1 ? 'review' : 'reviews'})</span>}
              </div>
            </div>

            {reviews.length === 0 ? (
              <p className="co-empty-muted">No learner reviews yet. Enroll in this course to be among the first learners!</p>
            ) : (
              <div className="co-reviews-grid">
                {reviews.slice(0, 6).map((rev, idx) => {
                  const rName = getReviewerDisplayName(rev);
                  const rAvatar = getReviewerAvatar(rev);
                  return (
                    <article key={rev._id || idx} className="co-review-card">
                      <div className="co-review-top">
                        <div className="co-reviewer-info">
                          <Avatar src={rAvatar} name={rName} size="sm" />
                          <div>
                            <strong>{rName}</strong>
                            <div className="co-review-stars" aria-label={`Rated ${rev.rating || 5} out of 5`}>
                              {Array.from({ length: 5 }).map((_, starIdx) => (
                                <Star
                                  key={starIdx}
                                  size={13}
                                  className={starIdx < Number(rev.rating || 0) ? 'co-star-filled' : 'co-star-muted'}
                                />
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                      {rev.comment && <p className="co-review-comment">{rev.comment}</p>}
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* FAQs */}
          {faqs.length > 0 && (
            <section className="co-section-card">
              <h2 className="co-section-title">Frequently Asked Questions</h2>
              <div className="co-faq-list">
                {faqs.map((faq, idx) => {
                  const isOpen = Boolean(expandedFaqs[idx]);
                  return (
                    <div key={idx} className="co-faq-item">
                      <button
                        type="button"
                        className="co-faq-trigger"
                        aria-expanded={isOpen}
                        onClick={() => toggleFaq(idx)}
                      >
                        <span className="co-faq-q">
                          <HelpCircle size={16} />
                          <span>{faq.question}</span>
                        </span>
                        <ChevronDown size={18} className={`co-chevron ${isOpen ? 'rotated' : ''}`} />
                      </button>
                      {isOpen && <div className="co-faq-answer">{faq.answer}</div>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
};

export default CourseOverviewPage;
