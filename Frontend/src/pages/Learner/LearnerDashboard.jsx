import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LearnerSidebar } from '../../components/learner/sidebar/LearnerSidebar';
import { LearnerTopNav } from '../../components/learner/dashboard/LearnerTopNav';
import { LearnerDashboardView } from '../../components/learner/dashboard/LearnerDashboardView';
import { DashboardSkeleton } from '../../components/common/Skeleton/SkeletonLoaders';
import { useToast } from '../../context/ToastContext';
import { useNavigationLoading, usePageLoading } from '../../context/useNavigationLoading';
import { API_BASE } from '../../config/api';
import { trackedFetch } from '../../lib/queryClient';
import { recordCourseReturnUrl } from '../../utils/navigationHelper';
import { clearAuthSession } from '../../utils/authSession';
import './LearnerDashboard.css';

const LearnerMyLearningView = lazy(() =>
  import('../../components/learner/mylearning/LearnerMyLearningView').then((m) => ({ default: m.LearnerMyLearningView }))
);
const LearnerBookmarksView = lazy(() =>
  import('../../components/learner/bookmarks/LearnerBookmarksView').then((m) => ({ default: m.LearnerBookmarksView }))
);
const LearnerIssuesView = lazy(() =>
  import('../../components/learner/issues/LearnerIssuesView').then((m) => ({ default: m.LearnerIssuesView }))
);
const LearnerContestHistoryView = lazy(() =>
  import('../../components/learner/contests/LearnerContestHistoryView').then((m) => ({ default: m.LearnerContestHistoryView }))
);
const LearnerAchievementsView = lazy(() =>
  import('../../components/learner/achievements/LearnerAchievementsView').then((m) => ({ default: m.LearnerAchievementsView }))
);
const LearnerFeedbackView = lazy(() =>
  import('../../components/learner/feedback/LearnerFeedbackView').then((m) => ({ default: m.LearnerFeedbackView }))
);
const LearnerExploreView = lazy(() =>
  import('../../components/learner/explore/LearnerExploreView').then((m) => ({ default: m.LearnerExploreView }))
);
const LearnerProfileView = lazy(() =>
  import('../../components/learner/profile/LearnerProfileView').then((m) => ({ default: m.LearnerProfileView }))
);
const LearnerSettingsView = lazy(() =>
  import('../../components/learner/settings/LearnerSettingsView').then((m) => ({ default: m.LearnerSettingsView }))
);
const CourseRatingModal = lazy(() =>
  import('../../components/learner/dashboard/LearnerDashboardOverview/CourseRatingModal').then((m) => ({ default: m.CourseRatingModal }))
);
const AnnouncementDetailsView = lazy(() =>
  import('../../components/learner/trending/AnnouncementDetailsView').then((m) => ({ default: m.AnnouncementDetailsView }))
);
const LogoutModal = lazy(() =>
  import('../../components/common/LogoutModal/LogoutModal').then((m) => ({ default: m.LogoutModal }))
);

export const LearnerDashboard = ({ user }) => {
  const { toast } = useToast();
  const navLoading = useNavigationLoading();
  const queryClient = useQueryClient();

  const cachedSummary = queryClient.getQueryData(['learner', 'dashboardSummary']);

  // Extract announcement slug if URL points to a trending details page
  const getInitialAnnouncementSlug = () => {
    const p = window.location.pathname || '';
    const match = p.match(/\/(?:learner\/)?trending\/([^/?#]+)/i);
    return match ? match[1] : null;
  };

  // Determine initial view from current browser URL
  const getInitialView = () => {
    const p = (window.location.pathname || '').toLowerCase();
    if (p.includes('/trending/')) return 'trending-detail';
    if (p.includes('/my-learning')) return 'my-learning';
    if (p.includes('/bookmarks')) return 'bookmarks';
    if (p.includes('/issues')) return 'issues';
    if (p.includes('/contest-history')) return 'contest-history';
    if (p.includes('/achievements')) return 'achievements';
    if (p.includes('/feedback')) return 'feedback';
    if (p.includes('/explore')) return 'explore';
    if (p.includes('/settings')) return 'settings';
    if (p.includes('/profile')) return 'profile';
    if (p.includes('/dashboard')) return 'dashboard';
    return 'dashboard';
  };

  const [activeView, setActiveView] = useState(getInitialView);
  const [selectedAnnouncementSlug, setSelectedAnnouncementSlug] = useState(getInitialAnnouncementSlug);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [enrolments, setEnrolments] = useState(() =>
    Array.isArray(cachedSummary?.enrolments) ? cachedSummary.enrolments : []
  );
  const [trendingItems, setTrendingItems] = useState(() =>
    Array.isArray(cachedSummary?.trending?.items) ? cachedSummary.trending.items : []
  );
  const [trendingCategories, setTrendingCategories] = useState(() =>
    Array.isArray(cachedSummary?.trending?.categories) && cachedSummary.trending.categories.length > 0
      ? cachedSummary.trending.categories
      : ['All Updates']
  );
  const [trendingCategoryCounts, setTrendingCategoryCounts] = useState(() =>
    cachedSummary?.trending?.categoryCounts || { 'All Updates': 0 }
  );
  const [trendingLoading, setTrendingLoading] = useState(() => !cachedSummary?.trending);
  const [trendingError, setTrendingError] = useState(null);
  usePageLoading(false, 'learner-dashboard');
  const [gamification, setGamification] = useState(() => ({
    points: cachedSummary?.stats?.totalPoints || 0,
    currentStreak: cachedSummary?.stats?.currentStreak || 0,
    longestStreak: cachedSummary?.stats?.longestStreak || 0
  }));
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [ratingModalCourse, setRatingModalCourse] = useState(null);

  // Normalize initial route to /learner/dashboard if hitting /learner or /dashboard
  useEffect(() => {
    const p = (window.location.pathname || '').toLowerCase();
    if (p === '/learner' || p === '/dashboard') {
      window.history.replaceState({}, '', '/learner/dashboard');
    }
  }, []);

  // Sync active view with browser back/forward buttons and SPA navigation
  useEffect(() => {
    const handleSync = () => {
      setActiveView(getInitialView());
      setSelectedAnnouncementSlug(getInitialAnnouncementSlug());
    };
    window.addEventListener('popstate', handleSync);
    window.addEventListener('upskillr_navigate', handleSync);
    return () => {
      window.removeEventListener('popstate', handleSync);
      window.removeEventListener('upskillr_navigate', handleSync);
    };
  }, []);

  const authToken = typeof window !== 'undefined' ? sessionStorage.getItem('upskillr_token') : null;

  // Single aggregated dashboard summary fetch (profile/stats, enrolments, trending, weeklyChallenge, notifications)
  const {
    data: summaryData,
    isLoading: summaryLoading,
    refetch: refetchSummary
  } = useQuery({
    queryKey: ['learner', 'dashboardSummary'],
    enabled: Boolean(authToken),
    staleTime: 45 * 1000,
    queryFn: async () => {
      const token = sessionStorage.getItem('upskillr_token');
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await trackedFetch(`${API_BASE}/learners/me/dashboard-summary`, { headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load learner dashboard.');
      }
      return data;
    }
  });

  const loading = Boolean(summaryLoading && !summaryData);

  // Sync summary response and seed child React Query keys so NotificationBell & WeeklyChallenges skip duplicate mount calls
  useEffect(() => {
    if (!summaryData?.success) return;

    if (Array.isArray(summaryData.enrolments)) {
      setEnrolments(summaryData.enrolments);
      queryClient.setQueryData(['learner', 'enrolments'], summaryData.enrolments);
    }

    if (summaryData.stats) {
      setGamification({
        points: summaryData.stats.totalPoints || 0,
        currentStreak: summaryData.stats.currentStreak || 0,
        longestStreak: summaryData.stats.longestStreak || 0
      });
    }

    if (summaryData.trending) {
      setTrendingItems(Array.isArray(summaryData.trending.items) ? summaryData.trending.items : []);
      setTrendingCategories(
        Array.isArray(summaryData.trending.categories) && summaryData.trending.categories.length > 0
          ? summaryData.trending.categories
          : ['All Updates']
      );
      setTrendingCategoryCounts(summaryData.trending.categoryCounts || { 'All Updates': 0 });
      setTrendingError(null);
      setTrendingLoading(false);
    }

    if (summaryData.weeklyChallenge) {
      queryClient.setQueryData(['learner', 'weeklyChallenge'], summaryData.weeklyChallenge);
    }

    if (summaryData.notifications) {
      queryClient.setQueryData(['notifications', 'learner'], summaryData.notifications);
    }
  }, [summaryData, queryClient]);

  // Individual refresh helpers (for targeted mutations / retry actions)
  const fetchMyEnrolments = useCallback(async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const headers = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const response = await trackedFetch(`${API_BASE}/courses/learner/my-enrolments`, { headers });
      const data = await response.json();
      if (data.success && Array.isArray(data.enrolments)) {
        setEnrolments(data.enrolments);
        queryClient.setQueryData(['learner', 'enrolments'], data.enrolments);
      }
    } catch (err) {
      console.error('Failed to fetch enrolments:', err);
    }
  }, [queryClient]);

  const fetchGamificationData = useCallback(async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      if (!token) return;

      const res = await trackedFetch(`${API_BASE}/learners/me`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success && data.stats) {
        setGamification({
          points: data.stats.totalPoints || 0,
          currentStreak: data.stats.currentStreak || 0,
          longestStreak: data.stats.longestStreak || 0
        });
      }
    } catch (err) {
      console.error('Failed to load gamification data:', err);
    }
  }, []);

  const fetchTrendingFeed = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setTrendingLoading(true);
    }
    setTrendingError(null);
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const headers = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await trackedFetch(`${API_BASE}/learners/me/trending`, { headers });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load trending updates.');
      }

      setTrendingItems(Array.isArray(data.items) ? data.items : []);
      setTrendingCategories(
        Array.isArray(data.categories) && data.categories.length > 0
          ? data.categories
          : ['All Updates']
      );
      setTrendingCategoryCounts(data.categoryCounts || { 'All Updates': 0 });
    } catch (err) {
      console.error('Failed to fetch trending feed:', err);
      setTrendingError(err.message || 'Unable to load trending updates right now.');
    } finally {
      setTrendingLoading(false);
    }
  }, []);

  const lastFocusSyncRef = useRef(0);
  useEffect(() => {
    const handlePointsUpdate = () => {
      fetchGamificationData();
      queryClient.invalidateQueries({ queryKey: ['learner', 'dashboardSummary'] });
    };
    const handleLiveSync = () => {
      if (document.visibilityState && document.visibilityState !== 'visible') return;
      if (Date.now() - lastFocusSyncRef.current < 30000) return;
      lastFocusSyncRef.current = Date.now();
      refetchSummary();
    };
    window.addEventListener('upskillr_points_updated', handlePointsUpdate);
    window.addEventListener('focus', handleLiveSync);
    document.addEventListener('visibilitychange', handleLiveSync);
    return () => {
      window.removeEventListener('upskillr_points_updated', handlePointsUpdate);
      window.removeEventListener('focus', handleLiveSync);
      document.removeEventListener('visibilitychange', handleLiveSync);
    };
  }, [fetchGamificationData, refetchSummary, queryClient]);

  // Refresh live course settings when switching into secondary views (skip initial dashboard mount)
  useEffect(() => {
    if (activeView === 'my-learning' || activeView === 'achievements') {
      fetchMyEnrolments();
    }
  }, [activeView, fetchMyEnrolments]);

  const getSafeExternalUrl = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') return null;
    try {
      const parsed = new URL(rawUrl.trim());
      return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null;
    } catch {
      return null;
    }
  };

  const handleSelectTrendingItem = (ann) => {
    if (!ann) return;
    if ((ann.sourceType === 'market_trend' || ann.openExternal) && ann.sourceUrl) {
      const safeUrl = getSafeExternalUrl(ann.sourceUrl);
      if (safeUrl) {
        window.open(safeUrl, '_blank', 'noopener,noreferrer');
      } else {
        toast?.error?.('Unable to open external article link.');
      }
      return;
    }
    setSelectedAnnouncementSlug(ann.slug);
    handleSelectView('trending-detail', `/learner/trending/${ann.slug}`);
  };

  const selectedTrendingAnnouncement = useMemo(() => {
    if (!selectedAnnouncementSlug || trendingItems.length === 0) return null;
    return trendingItems.find((item) => item.slug === selectedAnnouncementSlug) || null;
  }, [trendingItems, selectedAnnouncementSlug]);

  // Compute the single most recently viewed course strictly from actual user activity
  const recentlyViewedCourse = useMemo(() => {
    if (!enrolments || enrolments.length === 0) return null;

    // Filter enrolments that have a valid courseId
    const validEnrolments = enrolments.filter((e) => e.courseId);
    if (validEnrolments.length === 0) return null;

    // Sort by lastAccessedAt descending, fallback to enrolledAt
    const sorted = [...validEnrolments].sort((a, b) => {
      const timeA = new Date(a.lastAccessedAt || a.enrolledAt || 0).getTime();
      const timeB = new Date(b.lastAccessedAt || b.enrolledAt || 0).getTime();
      return timeB - timeA;
    });

    return sorted[0] || null;
  }, [enrolments]);

  // View Navigation Handler
  const handleSelectView = (viewId, path) => {
    setActiveView(viewId);
    setIsMobileSidebarOpen(false);
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Navigate to protected enrolled course Module Breakdown page (/learner/courses/:courseId)
  const handleNavigateToCourse = async (courseId) => {
    const targetId = typeof courseId === 'object' ? courseId?._id : courseId;
    if (!targetId) return;

    recordCourseReturnUrl();

    // Record course access in backend
    try {
      const token = sessionStorage.getItem('upskillr_token');
      if (token) {
        fetch(`${API_BASE}/courses/${targetId}/access`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ courseId: targetId })
        }).catch(() => {});
      }
    } catch (e) {}

    const path = `/learner/courses/${targetId}`;
    navLoading?.beginNavigation(path);
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
  };

  // Navigate to course details overview page (/courses/:courseId)
  const handleViewCourseOverview = (courseId) => {
    const targetId = typeof courseId === 'object' ? courseId?._id : courseId;
    if (!targetId) return;
    recordCourseReturnUrl();
    const path = `/courses/${targetId}`;
    navLoading?.beginNavigation(path);
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
  };

  // Enroll in a course (Verify auth + backend enrollment + redirect to My Learning)
  const handleEnrolCourse = async (courseId) => {
    const token = sessionStorage.getItem('upskillr_token');
    if (!token) {
      sessionStorage.setItem('upskillr_redirect_after_login', `/courses/${courseId}`);
      toast.info('Please log in to enroll in this course.');
      window.history.pushState({}, '', '/login');
      window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/login' } }));
      return;
    }

    try {
      const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      };

      const res = await fetch(`${API_BASE}/courses/enrol`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ courseId })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(res.status === 200 ? 'You are already enrolled in this course.' : '🎉 Enrolled successfully! Course added to My Learning.');
        await fetchMyEnrolments();
        window.dispatchEvent(new Event('upskillr_points_updated'));
        handleSelectView('my-learning', '/learner/my-learning?tab=not_started');
      } else {
        toast.error(data.message || 'Could not enroll in course. Please try again.');
      }
    } catch (err) {
      console.error('Error enrolling in course:', err);
      toast.error('Network error while enrolling. Please try again.');
    }
  };

  // Module Completion Handler (Backend-validated; never optimistically completes incomplete modules)
  const handleLessonComplete = async (courseId, moduleId) => {
    const token = sessionStorage.getItem('upskillr_token');

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`${API_BASE}/courses/${courseId}/modules/${moduleId}/complete`, {
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ targetType: 'module' })
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.success) {
        toast.warning(data.message || 'Complete all required lessons and content items in this module first.');
        return;
      }

      if (data.enrolment) {
        setEnrolments((prev) =>
          prev.map((enrol) => {
            const id = typeof enrol.courseId === 'object' ? enrol.courseId?._id : enrol.courseId;
            if (String(id) === String(courseId)) {
              return {
                ...enrol,
                ...data.enrolment,
                courseId: enrol.courseId,
                modulesProgress: data.modulesProgress || enrol.modulesProgress
              };
            }
            return enrol;
          })
        );
      }

      toast.success(data.message || 'Module completed!');
      if (data.pointsAwarded > 0) {
        toast.success(`⭐ +${data.pointsAwarded} Points awarded!`);
      }
      if (data.isCourseCompleted || data.enrolment?.progressPercentage === 100) {
        toast.success('🏆 Congratulations! You completed this course! Rate & Review is unlocked.');
      }
      window.dispatchEvent(new Event('upskillr_points_updated'));
    } catch (err) {
      console.error('Error completing module:', err);
      toast.error('Network error while completing module. Please try again.');
    }
  };

  // Sync enrolments after CourseRatingModal persists review via shared API
  const handleRatingSubmit = async () => {
    await fetchMyEnrolments();
    setRatingModalCourse(null);
  };

  // Logout Handler
  const handleLogout = async () => {
    try {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        credentials: 'include'
      });
    } catch (e) {}

    clearAuthSession();
    setEnrolments([]);
    setTrendingItems([]);

    window.history.replaceState({}, '', '/login');
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/login' } }));
  };

  if (loading) {
    return <DashboardSkeleton />;
  }

  return (
    <div className="learner-dashboard-root">
      {/* 1. Compact Top Navigation Bar (NO SEARCH BAR) */}
      <LearnerTopNav
        user={user}
        onToggleMobileSidebar={() => setIsMobileSidebarOpen((prev) => !prev)}
        onNavigateProfile={() => handleSelectView('profile', '/learner/profile')}
        onLogoutClick={() => setShowLogoutModal(true)}
        onLogoClick={() => handleSelectView('dashboard', '/learner/dashboard')}
        onNavigateToCourse={handleNavigateToCourse}
      />

      <div className="learner-dashboard-workspace">
        {/* 2. Collapsible Left Sidebar (6 navigation items + profile) */}
        <LearnerSidebar
          activeView={activeView}
          onSelectView={handleSelectView}
          user={user}
          isMobileOpen={isMobileSidebarOpen}
          onCloseMobile={() => setIsMobileSidebarOpen(false)}
        />

        {/* 3. Main Content Views (Distinct Pages) */}
        <main className="learner-main-content">
          <div className="learner-content-container">
            {/* PAGE A: DASHBOARD (/learner/dashboard) */}
            {activeView === 'dashboard' && (
              <LearnerDashboardView
                user={user}
                enrolments={enrolments}
                recentlyViewedCourse={recentlyViewedCourse}
                onNavigateToCourse={handleNavigateToCourse}
                onSelectView={handleSelectView}
                onSelectAnnouncement={handleSelectTrendingItem}
                trendingItems={trendingItems}
                trendingCategories={trendingCategories}
                trendingCategoryCounts={trendingCategoryCounts}
                trendingLoading={trendingLoading}
                trendingError={trendingError}
                onRetryTrending={() => fetchTrendingFeed()}
                loading={loading}
              />
            )}

            {/* PAGE: TRENDING IN TECH ANNOUNCEMENT DETAILS (/learner/trending/:slug) */}
            <Suspense fallback={<DashboardSkeleton showColdStart={false} />}>
              {activeView === 'trending-detail' && (
                <AnnouncementDetailsView
                  announcement={selectedTrendingAnnouncement}
                  relatedItems={trendingItems}
                  loading={trendingLoading}
                  onBack={() => handleSelectView('dashboard', '/learner/dashboard')}
                  onSelectAnnouncement={handleSelectTrendingItem}
                  onExploreCourses={() => handleSelectView('explore', '/learner/explore')}
                />
              )}

              {/* PAGE B: MY LEARNING (/learner/my-learning) */}
              {activeView === 'my-learning' && (
                <LearnerMyLearningView
                  enrolments={enrolments}
                  onNavigateToCourse={handleNavigateToCourse}
                  onViewCourseDetails={handleViewCourseOverview}
                  onLessonComplete={handleLessonComplete}
                  onRateCourse={(course) => setRatingModalCourse(course)}
                  onExploreCourses={() => handleSelectView('explore', '/learner/explore')}
                  loading={loading}
                />
              )}

              {/* Issues Reported Page */}
              {activeView === 'issues' && (
                <LearnerIssuesView />
              )}

              {/* My Contest History Page */}
              {activeView === 'contest-history' && (
                <LearnerContestHistoryView />
              )}

              {/* Bookmarks Page */}
              {activeView === 'bookmarks' && (
                <LearnerBookmarksView
                  onNavigate={(path) => {
                    window.history.pushState({}, '', path);
                    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
                  }}
                  onExploreCourses={() => handleSelectView('explore', '/learner/explore')}
                />
              )}

              {/* Achievements Page */}
              {activeView === 'achievements' && (
                <LearnerAchievementsView
                  gamification={gamification}
                  enrolments={enrolments}
                  onExploreCourses={() => handleSelectView('explore', '/learner/explore')}
                />
              )}

              {/* My Feedback Page */}
              {activeView === 'feedback' && (
                <LearnerFeedbackView
                  onNavigateToCourse={handleNavigateToCourse}
                  onExploreCourses={() => handleSelectView('explore', '/learner/explore')}
                />
              )}

              {/* Explore Courses Page */}
              {activeView === 'explore' && (
                <LearnerExploreView
                  enrolments={enrolments}
                  onEnrolCourse={handleEnrolCourse}
                  onNavigateToCourse={handleViewCourseOverview}
                />
              )}

              {/* Dedicated Profile Page */}
              {activeView === 'profile' && (
                <LearnerProfileView
                  user={user}
                  onNavigateSettings={() => handleSelectView('settings', '/learner/settings')}
                />
              )}

              {/* Dedicated Settings Page */}
              {activeView === 'settings' && (
                <LearnerSettingsView user={user} />
              )}
            </Suspense>
          </div>
        </main>
      </div>

      {/* Course Rating Modal */}
      {ratingModalCourse && (
        <Suspense fallback={null}>
          <CourseRatingModal
            isOpen={Boolean(ratingModalCourse)}
            course={ratingModalCourse}
            initialRating={(() => {
              const matchingEnrol = enrolments.find((e) => {
                const cId = typeof e.courseId === 'object' ? e.courseId?._id : e.courseId;
                return String(cId) === String(ratingModalCourse._id || ratingModalCourse.id);
              });
              if (matchingEnrol && matchingEnrol.rating) {
                return {
                  rating: matchingEnrol.rating,
                  feedback: matchingEnrol.feedback || '',
                  tags: matchingEnrol.feedbackTags || []
                };
              }
              return null;
            })()}
            onClose={() => setRatingModalCourse(null)}
            onSubmit={handleRatingSubmit}
          />
        </Suspense>
      )}

      {/* Logout Confirmation Modal */}
      {showLogoutModal && (
        <Suspense fallback={null}>
          <LogoutModal
            isOpen={showLogoutModal}
            onClose={() => setShowLogoutModal(false)}
            onConfirm={handleLogout}
          />
        </Suspense>
      )}
    </div>
  );
};

export default LearnerDashboard;
