import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider, useToast } from './context/ToastContext';
import { NavigationLoadingProvider } from './context/NavigationLoadingContext';
import { showDailyLoginToastOnce } from './utils/loginToastHelper';
import {
  useNavigationLoading,
  usePageLoading,
  shouldShowTransitionLoaderForPath
} from './context/useNavigationLoading';
import { Navbar } from './components/common/Navbar/Navbar';
import { Footer } from './components/common/Footer/Footer';
import { DashboardSkeleton, ColdStartNotice } from './components/common/Skeleton/SkeletonLoaders';
import { warmUpBackend, trackedFetch } from './lib/queryClient';
import { isCourseInternalUrl, recordCourseReturnUrl } from './utils/navigationHelper';
import { clearAuthSession, isProtectedPath, getRoleDashboardPath } from './utils/authSession';
import { getAnnouncementBySlug, MOCK_TRENDING_ANNOUNCEMENTS } from './data/trendingAnnouncements';
import { API_BASE, BACKEND_URL } from './config/api';

const HomePage = lazy(() => import('./pages/Home/HomePage').then((m) => ({ default: m.HomePage || m.default })));
const SignUp = lazy(() => import('./components/authentication/signup'));
const Login = lazy(() => import('./components/authentication/login'));
const ForgotPassword = lazy(() => import('./components/authentication/ForgotPassword'));
const InstructorDashboard = lazy(() => import('./pages/Instructor/InstructorDashboard').then((m) => ({ default: m.InstructorDashboard || m.default })));
const InstructorPausedPage = lazy(() => import('./pages/Instructor/InstructorPausedPage').then((m) => ({ default: m.InstructorPausedPage || m.default })));
const AdminDashboard = lazy(() => import('./pages/Admin/AdminDashboard').then((m) => ({ default: m.AdminDashboard || m.default })));
const LearnerDashboard = lazy(() => import('./pages/Learner/LearnerDashboard').then((m) => ({ default: m.LearnerDashboard || m.default })));
const ExploreCourses = lazy(() => import('./components/home/ExploreCourses/ExploreCourses').then((m) => ({ default: m.ExploreCourses || m.default })));
const ExploreInstructors = lazy(() => import('./components/home/ExploreInstructors/ExploreInstructors').then((m) => ({ default: m.ExploreInstructors || m.default })));
const CourseOverviewPage = lazy(() => import('./pages/CourseOverview/CourseOverviewPage').then((m) => ({ default: m.CourseOverviewPage || m.default })));
const CourseLearningPage = lazy(() => import('./pages/CourseLearning/CourseLearningPage').then((m) => ({ default: m.CourseLearningPage || m.default })));
const CourseWorkspacePage = lazy(() => import('./pages/CourseWorkspace/CourseWorkspacePage.jsx').then((m) => ({ default: m.CourseWorkspacePage || m.default })));
const QuizTakingPage = lazy(() => import('./pages/QuizTaking/QuizTakingPage.jsx').then((m) => ({ default: m.QuizTakingPage || m.default })));
const AssessmentTakingPage = lazy(() => import('./pages/AssessmentTaking/AssessmentTakingPage.jsx').then((m) => ({ default: m.AssessmentTakingPage || m.default })));
const WeeklyContestTakingPage = lazy(() => import('./pages/ContestTaking/WeeklyContestTakingPage.jsx').then((m) => ({ default: m.WeeklyContestTakingPage || m.default })));
const WeeklyContestLeaderboardPage = lazy(() => import('./pages/ContestTaking/WeeklyContestLeaderboardPage.jsx').then((m) => ({ default: m.WeeklyContestLeaderboardPage || m.default })));
const NotFound = lazy(() => import('./components/common/NotFound/NotFound').then((m) => ({ default: m.NotFound || m.default })));
const InstructorApplication = lazy(() => import('./components/instructor/application/InstructorApplication').then((m) => ({ default: m.InstructorApplication || m.default })));
const InstructorExploreCourses = lazy(() => import('./components/home/InstructorExploreCourses/InstructorExploreCourses').then((m) => ({ default: m.InstructorExploreCourses || m.default })));
const CertificateVerificationPage = lazy(() => import('./pages/CertificateVerification/CertificateVerificationPage').then((m) => ({ default: m.CertificateVerificationPage || m.default })));
const AnnouncementDetailsView = lazy(() => import('./components/learner/trending/AnnouncementDetailsView').then((m) => ({ default: m.AnnouncementDetailsView || m.default })));

function AppContent() {
  const [currentPath, setCurrentPath] = useState(() => window.location.pathname + window.location.search);
  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;
  const navLoading = useNavigationLoading();
  const beginNavigationRef = useRef(navLoading?.beginNavigation);
  beginNavigationRef.current = navLoading?.beginNavigation;
  const { toast } = useToast();
  const toastRef = useRef(toast);
  useEffect(() => {
    toastRef.current = toast;
  }, [toast]);
  // Session-only: do NOT initialize from persistent localStorage
  const [currentUser, setCurrentUser] = useState(() => {
    const sessionStored = sessionStorage.getItem('upskillr_user');
    if (sessionStored) {
      try { return JSON.parse(sessionStored); } catch (e) { return null; }
    }
    return null;
  });
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const suppressRedirectSaveRef = useRef(false);
  const [authChecking, setAuthChecking] = useState(true);
  usePageLoading(authChecking, 'auth-session');

  useEffect(() => {
    // Wake sleeping backend immediately (Render cold-start warm-up)
    warmUpBackend();
    // Purge any lingering persistent auth in localStorage
    localStorage.removeItem('upskillr_token');
    localStorage.removeItem('upskillr_user');

    const revalidateSession = async ({ blockUi = false } = {}) => {
      if (blockUi) {
        setAuthChecking(true);
      }
      const sessionToken = sessionStorage.getItem('upskillr_token');
      try {
        const headers = {};
        if (sessionToken) {
          headers['Authorization'] = `Bearer ${sessionToken}`;
        }
        const res = await trackedFetch(`${API_BASE}/auth/me`, {
          headers,
          credentials: 'include',
          cache: 'no-store'
        });
        const data = await res.json();
        if (res.ok && data.success && data.user) {
          suppressRedirectSaveRef.current = false;
          setCurrentUser(data.user);
          sessionStorage.setItem('upskillr_user', JSON.stringify(data.user));
          if (data.token) {
            sessionStorage.setItem('upskillr_token', data.token);
          }
          return true;
        }
        // Account deleted, token invalid, or session expired -> invalidate immediately
        suppressRedirectSaveRef.current = true;
        clearAuthSession();
        setCurrentUser(null);
        if (isProtectedPath(window.location.pathname)) {
          window.history.replaceState({}, '', '/login');
          setCurrentPath('/login');
        }
        return false;
      } catch (err) {
        if (!sessionToken) {
          clearAuthSession();
          setCurrentUser(null);
        }
        return false;
      } finally {
        if (blockUi) {
          setAuthChecking(false);
        }
      }
    };

    const checkAuthStatus = async () => {
      // 1. Support legacy / direct URL params if present (session-only)
      const urlParams = new URLSearchParams(window.location.search);

      // Clear session state cleanly on OAuth error or post-deletion landing
      if (urlParams.has('error') || urlParams.get('deleted') === '1') {
        suppressRedirectSaveRef.current = true;
        clearAuthSession({ accountDeleted: urlParams.get('deleted') === '1' });
        setCurrentUser(null);
        setAuthChecking(false);
        return;
      }

      const oauthCode = urlParams.get('oauth_code');
      if (oauthCode) {
        try {
          if (!window.__upskillrOAuthExchanges) window.__upskillrOAuthExchanges = new Map();
          let exchangePromise = window.__upskillrOAuthExchanges.get(oauthCode);
          if (!exchangePromise) {
            exchangePromise = fetch(`${API_BASE}/auth/oauth/exchange`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ code: oauthCode })
            })
              .then((r) => r.json().then((d) => ({ ok: r.ok, data: d })))
              .finally(() => {
                setTimeout(() => window.__upskillrOAuthExchanges?.delete(oauthCode), 5000);
              });
            window.__upskillrOAuthExchanges.set(oauthCode, exchangePromise);
          }

          const { ok, data } = await exchangePromise;
          if (ok && data?.success && data?.user && data?.token) {
            suppressRedirectSaveRef.current = false;
            sessionStorage.setItem('upskillr_token', data.token);
            sessionStorage.setItem('upskillr_user', JSON.stringify(data.user));
            setCurrentUser(data.user);
            showDailyLoginToastOnce(data.user, toastRef.current);
            const redirectPath = sessionStorage.getItem('upskillr_redirect_after_login');
            sessionStorage.removeItem('upskillr_redirect_after_login');
            const targetPath = redirectPath || getRoleDashboardPath(data.user);
            window.history.replaceState({}, document.title, targetPath);
            setCurrentPath(targetPath);
            setAuthChecking(false);
            return;
          }
        } catch (e) {
          console.error('OAuth code exchange failed', e);
        }
        // Strip consumed/expired oauth_code from URL and continue checking cookie session
        urlParams.delete('oauth_code');
        const cleanedSearch = urlParams.toString();
        window.history.replaceState({}, document.title, window.location.pathname + (cleanedSearch ? `?${cleanedSearch}` : ''));
      }

      const token = urlParams.get('token');
      const userParam = urlParams.get('user');

      if (token && userParam) {
        try {
          let user;
          try {
            user = JSON.parse(decodeURIComponent(userParam));
          } catch (e1) {
            user = JSON.parse(userParam);
          }
          sessionStorage.setItem('upskillr_token', token);
          sessionStorage.setItem('upskillr_user', JSON.stringify(user));
          setCurrentUser(user);
          showDailyLoginToastOnce(user, toastRef.current);
          const redirectPath = sessionStorage.getItem('upskillr_redirect_after_login');
          sessionStorage.removeItem('upskillr_redirect_after_login');
          const defaultTarget = getRoleDashboardPath(user);
          const targetPath = redirectPath || defaultTarget;
          window.history.replaceState({}, document.title, targetPath);
          setCurrentPath(targetPath);
          setAuthChecking(false);
          return;
        } catch (e) {
          console.error('Failed to parse user data from OAuth callback URL', e);
        }
      }

      // 2. Skip unnecessary /api/auth/me probe on auth entry pages when no local session exists
      //    (prevents expected 401 console errors in Incognito/logged-out tabs)
      const sessionToken = sessionStorage.getItem('upskillr_token');
      const sessionUser = sessionStorage.getItem('upskillr_user');
      const currentLowerPath = (window.location.pathname || '').toLowerCase();
      const isAuthEntryPage =
        currentLowerPath === '/login' ||
        currentLowerPath === '/signup' ||
        currentLowerPath === '/forgot-password';
      if (isAuthEntryPage && !sessionToken && !sessionUser) {
        setCurrentUser(null);
        setAuthChecking(false);
        return;
      }

      // 3. Validate session via backend /api/auth/me (sends HttpOnly session cookie + checks MongoDB existence)
      try {
        const headers = {};
        if (sessionToken) {
          headers['Authorization'] = `Bearer ${sessionToken}`;
        }
        const res = await trackedFetch(`${API_BASE}/auth/me`, {
          headers,
          credentials: 'include',
          cache: 'no-store'
        });
        const data = await res.json();
        if (res.ok && data.success && data.user) {
          suppressRedirectSaveRef.current = false;
          setCurrentUser(data.user);
          sessionStorage.setItem('upskillr_user', JSON.stringify(data.user));
          if (data.token) {
            sessionStorage.setItem('upskillr_token', data.token);
          }
          const redirectPath = sessionStorage.getItem('upskillr_redirect_after_login');
          if (redirectPath) {
            sessionStorage.removeItem('upskillr_redirect_after_login');
            window.history.replaceState({}, document.title, redirectPath);
            setCurrentPath(redirectPath);
          } else if (window.location.pathname === '/dashboard' || window.location.pathname === '/login') {
            const targetPath = getRoleDashboardPath(data.user);
            window.history.replaceState({}, document.title, targetPath);
            setCurrentPath(targetPath);
          }
        } else {
          // Unauthenticated or deleted in current session -> clear session state
          suppressRedirectSaveRef.current = true;
          clearAuthSession();
          setCurrentUser(null);
          if (isProtectedPath(window.location.pathname)) {
            window.history.replaceState({}, '', '/login');
            setCurrentPath('/login');
          }
        }
      } catch (err) {
        // Backend not reachable or network error
        if (!sessionToken) {
          clearAuthSession();
          setCurrentUser(null);
        }
      } finally {
        setAuthChecking(false);
      }
    };

    checkAuthStatus();

    // Global credentials: 'include' injection + 401 / deleted-account guard for backend API requests
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
      const urlStr = typeof input === 'string' ? input : (input?.url || '');
      const isBackendRequest =
        (API_BASE && urlStr.startsWith(API_BASE)) ||
        (BACKEND_URL && urlStr.startsWith(BACKEND_URL)) ||
        urlStr.startsWith('/api/');
      const finalInit = isBackendRequest && init.credentials === undefined
        ? { ...init, credentials: 'include' }
        : init;
      const response = await originalFetch(input, finalInit);
      try {
        const isApiCall = API_BASE ? urlStr.startsWith(API_BASE) : isBackendRequest;
        const isCredentialEndpoint = /\/auth\/(login|signup|send-otp|verify-otp|verify-login-otp|forgot-password|reset-password|me)(\?|$)/.test(urlStr);
        if (isApiCall && !isCredentialEndpoint && response.status === 401) {
          const hadSession = Boolean(currentUserRef.current || sessionStorage.getItem('upskillr_token'));
          if (hadSession) {
            suppressRedirectSaveRef.current = true;
            currentUserRef.current = null;
            clearAuthSession();
            setCurrentUser(null);
            if (isProtectedPath(window.location.pathname)) {
              window.history.replaceState({}, '', '/login');
              setCurrentPath('/login');
            }
          }
        }
      } catch (_) {}
      return response;
    };

    const handlePopState = () => {
      const nextPath = window.location.pathname + window.location.search;
      if (isProtectedPath(nextPath)) {
        const hasToken = Boolean(sessionStorage.getItem('upskillr_token'));
        const hasUser = Boolean(sessionStorage.getItem('upskillr_user'));
        if (!hasToken || !hasUser || !currentUserRef.current) {
          suppressRedirectSaveRef.current = true;
          clearAuthSession();
          setCurrentUser(null);
          window.history.replaceState({}, '', '/login');
          setCurrentPath('/login');
          return;
        }
        setCurrentPath(nextPath);
        revalidateSession();
        return;
      }
      setCurrentPath(nextPath);
    };

    const handlePageShow = (event) => {
      const pathNow = window.location.pathname + window.location.search;
      if (isProtectedPath(pathNow)) {
        const hasToken = Boolean(sessionStorage.getItem('upskillr_token'));
        const hasUser = Boolean(sessionStorage.getItem('upskillr_user'));
        if (!hasToken || !hasUser) {
          suppressRedirectSaveRef.current = true;
          clearAuthSession();
          setCurrentUser(null);
          window.history.replaceState({}, '', '/login');
          setCurrentPath('/login');
          return;
        }
        // Always revalidate against backend when restored from browser back-forward cache
        if (event.persisted) {
          revalidateSession({ blockUi: true });
        } else {
          revalidateSession();
        }
      }
    };

    const handleAuthInvalidated = () => {
      suppressRedirectSaveRef.current = true;
      currentUserRef.current = null;
      setCurrentUser(null);
      if (isProtectedPath(window.location.pathname)) {
        window.history.replaceState({}, '', '/login');
        setCurrentPath('/login');
      }
    };

    // Custom event listener for seamless internal SPA navigation
    const handleNavigate = (e) => {
      const nextPath = e?.detail?.path || (window.location.pathname + window.location.search);
      const prevPath = currentPathRef.current;

      // Block SPA navigation into protected routes without an active valid session
      if (isProtectedPath(nextPath)) {
        const storedUserStr = sessionStorage.getItem('upskillr_user');
        const storedTok = sessionStorage.getItem('upskillr_token');
        if (!storedUserStr || !storedTok) {
          suppressRedirectSaveRef.current = true;
          clearAuthSession();
          setCurrentUser(null);
          window.history.replaceState({}, '', '/login');
          setCurrentPath('/login');
          return;
        }
        suppressRedirectSaveRef.current = false;
      }

      // Trigger full-screen loader immediately for learner/course route transitions
      try {
        const storedUser = currentUserRef.current;
        const cleanNext = (nextPath || '').toLowerCase().split('?')[0].split('#')[0];
        const isWorkspaceOrDirectLearnerRoute =
          cleanNext.startsWith('/learn/') ||
          cleanNext.startsWith('/learner') ||
          cleanNext.startsWith('/dashboard') ||
          cleanNext.startsWith('/quiz/') ||
          cleanNext.startsWith('/assessment/');
        if (
          nextPath !== prevPath &&
          shouldShowTransitionLoaderForPath(nextPath) &&
          (storedUser?.role === 'learner' || isWorkspaceOrDirectLearnerRoute)
        ) {
          beginNavigationRef.current?.(nextPath);
        }
      } catch (navErr) {}

      // Auto-record return URL when transitioning from an outside view into a course or workspace
      try {
        const isTargetCourse = isCourseInternalUrl(nextPath);
        const currentUrl = window.location.pathname + window.location.search;
        const isCurrentCourse = isCourseInternalUrl(currentUrl);
        if (isTargetCourse && !isCurrentCourse) {
          recordCourseReturnUrl(currentUrl);
        }
      } catch (err) {}

      setCurrentPath(nextPath);
      const stored = sessionStorage.getItem('upskillr_user');
      if (stored) {
        try {
          setCurrentUser(JSON.parse(stored));
        } catch (e) { }
      } else {
        setCurrentUser(null);
      }
    };

    // Custom event listener for when the user profile or avatar is updated
    const handleUserUpdate = () => {
      const stored = sessionStorage.getItem('upskillr_user');
      if (stored) {
        try {
          setCurrentUser(JSON.parse(stored));
        } catch (e) { }
      } else {
        setCurrentUser(null);
      }
    };

    const handleRefreshAuth = () => {
      revalidateSession({ blockUi: false });
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('upskillr_auth_invalidated', handleAuthInvalidated);
    window.addEventListener('upskillr_navigate', handleNavigate);
    window.addEventListener('upskillr_user_updated', handleUserUpdate);
    window.addEventListener('upskillr_refresh_auth', handleRefreshAuth);

    return () => {
      window.fetch = originalFetch;
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('upskillr_auth_invalidated', handleAuthInvalidated);
      window.removeEventListener('upskillr_navigate', handleNavigate);
      window.removeEventListener('upskillr_user_updated', handleUserUpdate);
      window.removeEventListener('upskillr_refresh_auth', handleRefreshAuth);
    };
  }, []);

  // Normalize unauthenticated protected routes cleanly to /login
  useEffect(() => {
    if (!authChecking && !currentUser && isProtectedPath(currentPath)) {
      if (!suppressRedirectSaveRef.current) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
      }
      window.history.replaceState({}, '', '/login');
      setCurrentPath('/login');
    }
  }, [authChecking, currentUser, currentPath]);

  const handleLogout = async () => {
    try {
      await fetch(`${API_BASE}/auth/logout`, {
        method: 'POST',
        credentials: 'include'
      });
    } catch (e) { }
    suppressRedirectSaveRef.current = true;
    clearAuthSession();
    setCurrentUser(null);
    window.history.replaceState({}, '', '/login');
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/login' } }));
  };

  const renderContent = () => {
    const rawPath = (currentPath || '').toLowerCase();
    const path = rawPath.split('?')[0].split('#')[0];

    // Do NOT block public browsing pages on /api/auth/me; let them render & fetch in parallel!
    const isPublicNoAuthBlockPath =
      path === '/' ||
      path === '/explore' ||
      path === '/courses' ||
      path === '/instructors' ||
      path.startsWith('/courses/') ||
      path.startsWith('/course/') ||
      path.startsWith('/explore/') ||
      path.startsWith('/explore-courses/') ||
      path.startsWith('/verify');

    if (authChecking && !isPublicNoAuthBlockPath) {
      return <DashboardSkeleton />;
    }

    // 0. General Dashboard Route
    if (path === '/dashboard') {
      if (currentUser) {
        const targetPath = getRoleDashboardPath(currentUser);
        if (currentPath !== targetPath) {
          window.history.replaceState({}, '', targetPath);
        }
        if (currentUser.role === 'admin') {
          return <AdminDashboard user={currentUser} onLogout={handleLogout} />;
        }
        return currentUser.role === 'instructor' ? (
          currentUser.accountStatus === 'paused' || currentUser.applicationStatus !== 'approved' ? (
            <InstructorApplication user={currentUser} onLogout={handleLogout} />
          ) : (
            <InstructorDashboard user={currentUser} onLogout={handleLogout} />
          )
        ) : (
          <LearnerDashboard user={currentUser} />
        );
      }
      return <Login />;
    }

    // 1. Auth Routing
    if (path === '/login' || path === '/signin') {
      if (currentUser) {
        const redirectPath = sessionStorage.getItem('upskillr_redirect_after_login');
        if (redirectPath) {
          sessionStorage.removeItem('upskillr_redirect_after_login');
          window.history.replaceState({}, '', redirectPath);
          if (currentUser.role === 'admin') {
            return <AdminDashboard user={currentUser} onLogout={handleLogout} />;
          }
          return currentUser.role === 'instructor' ? (
            currentUser.accountStatus === 'paused' || currentUser.applicationStatus !== 'approved' ? (
              <InstructorApplication user={currentUser} onLogout={handleLogout} />
            ) : (
              <InstructorDashboard user={currentUser} onLogout={handleLogout} />
            )
          ) : (
            <LearnerDashboard user={currentUser} />
          );
        }
        const targetPath = getRoleDashboardPath(currentUser);
        if (currentPath !== targetPath) {
          window.history.replaceState({}, '', targetPath);
        }
        if (currentUser.role === 'admin') {
          return <AdminDashboard user={currentUser} onLogout={handleLogout} />;
        }
        return currentUser.role === 'instructor' ? (
          currentUser.accountStatus === 'paused' || currentUser.applicationStatus !== 'approved' ? (
            <InstructorApplication user={currentUser} onLogout={handleLogout} />
          ) : (
            <InstructorDashboard user={currentUser} onLogout={handleLogout} />
          )
        ) : (
          <LearnerDashboard user={currentUser} />
        );
      }
      return <Login />;
    }
    if (path === '/signup' || path === '/register') {
      if (currentUser) {
        const targetPath = getRoleDashboardPath(currentUser);
        if (currentPath !== targetPath) {
          window.history.replaceState({}, '', targetPath);
        }
        if (currentUser.role === 'admin') {
          return <AdminDashboard user={currentUser} onLogout={handleLogout} />;
        }
        return currentUser.role === 'instructor' ? (
          currentUser.accountStatus === 'paused' || currentUser.applicationStatus !== 'approved' ? (
            <InstructorApplication user={currentUser} onLogout={handleLogout} />
          ) : (
            <InstructorDashboard user={currentUser} onLogout={handleLogout} />
          )
        ) : (
          <LearnerDashboard user={currentUser} />
        );
      }
      return <SignUp />;
    }
    if (path === '/forgot-password' || path === '/reset-password') {
      if (currentUser) {
        const targetPath = getRoleDashboardPath(currentUser);
        if (currentPath !== targetPath) {
          window.history.replaceState({}, '', targetPath);
        }
        if (currentUser.role === 'admin') {
          return <AdminDashboard user={currentUser} onLogout={handleLogout} />;
        }
        return currentUser.role === 'instructor' ? (
          currentUser.accountStatus === 'paused' || currentUser.applicationStatus !== 'approved' ? (
            <InstructorApplication user={currentUser} onLogout={handleLogout} />
          ) : (
            <InstructorDashboard user={currentUser} onLogout={handleLogout} />
          )
        ) : (
          <LearnerDashboard user={currentUser} />
        );
      }
      return <ForgotPassword />;
    }
    // 2. Protected Role-based Routing
    if (path.startsWith('/instructor/') || path === '/instructor') {
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      if (currentUser.role !== 'instructor') {
        return <NotFound />;
      }

      const appStatus = currentUser.applicationStatus || 'not_started';
      const isPaused = currentUser.accountStatus === 'paused';
      const isApplicationPath = path.startsWith('/instructor/application');
      const isPausedPath = path.startsWith('/instructor/paused');

      // Paused instructors -> Dedicated Paused Account page only
      if (isPaused) {
        if (!isPausedPath) {
          window.history.replaceState({}, '', '/instructor/paused');
        }
        return <InstructorPausedPage onLogout={handleLogout} />;
      }

      // Non-paused instructors cannot stay on /instructor/paused
      if (isPausedPath) {
        const target = appStatus === 'approved' ? '/instructor/dashboard' : '/instructor/application';
        window.history.replaceState({}, '', target);
        return appStatus === 'approved'
          ? <InstructorDashboard user={currentUser} onLogout={handleLogout} />
          : <InstructorApplication user={currentUser} onLogout={handleLogout} />;
      }

      // Non-approved instructors cannot access Instructor Dashboard
      if (appStatus !== 'approved') {
        if (!isApplicationPath) {
          window.history.replaceState({}, '', '/instructor/application');
        }
        return <InstructorApplication user={currentUser} onLogout={handleLogout} />;
      }

      // Approved active instructor -> Force /instructor/dashboard if attempting /instructor/application
      if (isApplicationPath && appStatus === 'approved') {
        window.history.replaceState({}, '', '/instructor/dashboard');
        return <InstructorDashboard user={currentUser} onLogout={handleLogout} />;
      }

      return <InstructorDashboard user={currentUser} onLogout={handleLogout} />;
    }
    // Protected Enrolled Course Module Breakdown: /learner/courses/:courseId or /my-learning/courses/:courseId
    const learnerCourseMatch = currentPath.match(/^\/(?:learner|my-learning)\/courses\/([^/?#]+)/i);
    if (learnerCourseMatch) {
      const courseId = learnerCourseMatch[1];
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      if (currentUser.role !== 'learner') {
        return <NotFound />;
      }
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <CourseLearningPage courseId={courseId} user={currentUser} />
        </div>
      );
    }

    if (path === '/admin' || path.startsWith('/admin/')) {
      if (!currentUser || currentUser.role !== 'admin') {
        const navigateTo = (target) => {
          window.history.pushState({}, '', target);
          window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: target } }));
        };
        window.history.replaceState({}, '', '/login');
        return <Login onLoginSuccess={(user) => {
          setCurrentUser(user);
          navigateTo(user?.role === 'admin' ? '/admin' : '/learner/dashboard');
        }} navigate={navigateTo} />;
      }
      return <AdminDashboard user={currentUser} onLogout={handleLogout} />;
    }

    if (path.startsWith('/learner/') || path === '/learner' || (currentUser?.role === 'learner' && (path === '/profile' || path === '/settings'))) {
      if (path === '/profile') window.history.replaceState({}, '', '/learner/profile');
      if (path === '/settings') window.history.replaceState({}, '', '/learner/settings');
      if (path === '/learner') window.history.replaceState({}, '', '/learner/dashboard');
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      if (currentUser.role !== 'learner') {
        return <NotFound />;
      }
      return <LearnerDashboard user={currentUser} />;
    }

    // Public / Learner Trending Announcement Details Route: /trending/:slug or /learner/trending/:slug
    const trendingSlugMatch = currentPath.match(/^\/(?:learner\/)?trending\/([^/?#]+)/i);
    if (trendingSlugMatch) {
      const slug = trendingSlugMatch[1];
      if (currentUser?.role === 'learner') {
        const targetPath = `/learner/trending/${slug}`;
        if (currentPath !== targetPath) {
          window.history.replaceState({}, '', targetPath);
        }
        return <LearnerDashboard user={currentUser} />;
      }
      const ann = getAnnouncementBySlug(slug) || MOCK_TRENDING_ANNOUNCEMENTS[0];
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <div style={{ padding: '32px 16px', minHeight: 'calc(100vh - 160px)' }}>
            <AnnouncementDetailsView
              announcement={ann}
              onBack={() => {
                window.history.pushState({}, '', '/');
                window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/' } }));
              }}
              onSelectAnnouncement={(a) => {
                const p = `/trending/${a.slug}`;
                window.history.pushState({}, '', p);
                window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: p } }));
              }}
              onExploreCourses={() => {
                window.history.pushState({}, '', '/explore');
                window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/explore' } }));
              }}
            />
          </div>
          <Footer />
        </div>
      );
    }

    // 3. Public Routing
    const instructorExploreMatch = currentPath.match(/^\/(?:explore-courses|explore)\/instructor\/([^/?#]+)/i);
    if (instructorExploreMatch) {
      const instructorId = instructorExploreMatch[1];
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <InstructorExploreCourses instructorId={instructorId} user={currentUser} />
          <Footer />
        </div>
      );
    }

    // Public Certificate Verification Route: /verify-certificate/:certificateId or /verify/:certificateId
    const certVerifyMatch = currentPath.match(/^\/(?:verify-certificate|verify)(?:\/([^/?#]+))?/i);
    if (certVerifyMatch) {
      const certificateId = certVerifyMatch[1] || '';
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <CertificateVerificationPage certificateId={certificateId} user={currentUser} />
          <Footer />
        </div>
      );
    }

    if (path === '/instructors') {
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <ExploreInstructors />
          <Footer />
        </div>
      );
    }
    
    // Dedicated Standalone Assessment Workspace & Attempt Page
    const assessmentAttemptMatch = currentPath.match(/^\/assessment\/([^/?#]+)\/([^/?#]+)\/attempt\/([^/?#]+)/i);
    if (assessmentAttemptMatch) {
      const courseId = assessmentAttemptMatch[1];
      const assessmentId = assessmentAttemptMatch[2];
      const attemptId = assessmentAttemptMatch[3];
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      if (currentUser.role !== 'learner') {
        return <NotFound />;
      }
      return (
        <AssessmentTakingPage
          courseId={courseId}
          assessmentId={assessmentId}
          attemptId={attemptId}
          user={currentUser}
        />
      );
    }

    const assessmentStartMatch = currentPath.match(/^\/assessment\/([^/?#]+)\/([^/?#]+)/i);
    if (assessmentStartMatch) {
      const courseId = assessmentStartMatch[1];
      const assessmentId = assessmentStartMatch[2];
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      if (currentUser.role !== 'learner') {
        return <NotFound />;
      }
      return (
        <AssessmentTakingPage
          courseId={courseId}
          assessmentId={assessmentId}
          user={currentUser}
        />
      );
    }

    // Dedicated Standalone Weekly Contest Leaderboard Page
    const contestLbMatch = currentPath.match(/^\/contest\/([^/?#]+)\/leaderboard/i);
    if (contestLbMatch) {
      const contestId = contestLbMatch[1];
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      return <WeeklyContestLeaderboardPage contestId={contestId} />;
    }

    // Dedicated Standalone Distraction-Free Weekly Contest Page
    const contestMatch = currentPath.match(/^\/contest\/([^/?#]+)/i);
    if (contestMatch) {
      const contestId = contestMatch[1];
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      return <WeeklyContestTakingPage contestId={contestId} />;
    }

    // Dedicated Standalone Distraction-Free Quiz Taking Page
    const quizAttemptMatch = currentPath.match(/^\/quiz\/([^/?#]+)\/([^/?#]+)\/attempt\/([^/?#]+)/i);
    if (quizAttemptMatch) {
      const courseId = quizAttemptMatch[1];
      const quizId = quizAttemptMatch[2];
      const attemptId = quizAttemptMatch[3];
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      return <QuizTakingPage courseId={courseId} quizId={quizId} attemptId={attemptId} user={currentUser} />;
    }

    // Dedicated Course Learning Workspace: /learn/:courseId (3-Panel Focused Workspace)
    const courseLearnMatch = currentPath.match(/^\/learn\/([^/?#]+)/i);
    if (courseLearnMatch) {
      const courseId = courseLearnMatch[1];
      if (!currentUser) {
        sessionStorage.setItem('upskillr_redirect_after_login', currentPath);
        return <Login />;
      }
      return <CourseWorkspacePage courseId={courseId} user={currentUser} />;
    }

    // Course Overview Route: /courses/:courseId or /course/:courseId
    const courseOverviewMatch = currentPath.match(/^\/(?:courses|course)\/([^/?#]+)/i);
    if (courseOverviewMatch) {
      const courseId = courseOverviewMatch[1];
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <CourseOverviewPage courseId={courseId} user={currentUser} />
          {currentUser?.role !== 'learner' && <Footer />}
        </div>
      );
    }

    if (path === '/explore' || path === '/courses') {
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <ExploreCourses />
          <Footer />
        </div>
      );
    }
    if (path === '/') {
      return (
        <div className="app-main">
          <Navbar user={currentUser} />
          <HomePage />
          <Footer />
        </div>
      );
    }

    // 4. Fallback 404
    return <NotFound />;
  };

  return (
    <>
      <Suspense fallback={<DashboardSkeleton />}>{renderContent()}</Suspense>
      <ColdStartNotice />
    </>
  );
}

function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <NavigationLoadingProvider>
          <AppContent />
        </NavigationLoadingProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}

export default App;
