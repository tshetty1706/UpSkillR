import { useState, useEffect, useCallback } from 'react';
import {
  LayoutGrid,
  UserCheck,
  Clock,
  Users,
  BookOpen,
  Megaphone,
  Activity,
  LogOut,
  RefreshCw,
  Sun,
  Moon,
  Bell,
  ChevronRight,
  GraduationCap,
  ArrowUpRight,
  Menu,
  X,
  TrendingUp,
  Eye,
  Search,
  ArrowLeft,
  Star,
  Award,
  ChevronDown,
  MessageSquare,
  FileText,
  HelpCircle,
  Plus,
  Trash2,
  Send,
  Mail,
  Sliders,
  Trophy
} from 'lucide-react';
import { API_BASE } from '../../config/api';
import { useTheme } from '../../context/ThemeContext';
import { InstructorReviewDetail, getStatusDisplay } from './InstructorReviewDetail';
import { AdminWeeklyContests } from './AdminWeeklyContests';
import './AdminDashboard.css';

const NAV_ITEMS = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'applications', label: 'Instructor Applications', icon: UserCheck },
  { id: 'inactivity', label: 'Inactivity Monitoring', icon: Clock },
  { id: 'instructor-messages', label: 'Instructor Messages', icon: Mail },
  { id: 'announcements', label: 'Announcements', icon: Megaphone },
  { id: 'contests', label: 'Weekly Contests', icon: Trophy },
  { id: 'instructors', label: 'Instructor', icon: GraduationCap },
  { id: 'users', label: 'Learner', icon: Users },
  { id: 'courses', label: 'Courses', icon: BookOpen },
  { id: 'activities', label: 'Recent Activities', icon: Activity }
];

const TIMEFRAMES = ['7D', '30D', '3M', '6M', '1Y'];
const DEFAULT_PAGE_SIZE = 10;
const INITIAL_PAGINATION = { currentPage: 1, pageSize: DEFAULT_PAGE_SIZE, totalRecords: 0, totalPages: 1 };

function AdminPagination({ pagination, onPageChange }) {
  if (!pagination || pagination.totalRecords === 0) return null;
  const { currentPage, totalPages, totalRecords, pageSize } = pagination;
  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(totalRecords, currentPage * pageSize);

  const pages = [];
  const maxVisible = 5;
  let pStart = Math.max(1, currentPage - 2);
  let pEnd = Math.min(totalPages, pStart + maxVisible - 1);
  if (pEnd - pStart + 1 < maxVisible) {
    pStart = Math.max(1, pEnd - maxVisible + 1);
  }
  for (let p = pStart; p <= pEnd; p++) pages.push(p);

  return (
    <div className="admin-pagination-bar" role="navigation" aria-label="Pagination">
      <span className="admin-pagination-info">
        Showing {start}–{end} of {totalRecords}
      </span>
      <div className="admin-pagination-controls">
        <button
          type="button"
          className="admin-page-btn"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
        >
          Previous
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            className={`admin-page-btn ${p === currentPage ? 'active' : ''}`}
            onClick={() => onPageChange(p)}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          className="admin-page-btn"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function AdminDashboard({ user, onLogout }) {
  const { theme, toggleTheme } = useTheme();
  const [activeTab, setActiveTab] = useState('overview');
  const [timeframe, setTimeframe] = useState('30D');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState({
    stats: {
      totalLearners: 0,
      totalInstructors: 0,
      verifiedInstructors: 0,
      totalCourses: 0,
      publishedCourses: 0,
      pendingApplications: 0
    },
    analytics: {
      range: '30D',
      enrollmentsInRange: 0,
      newLearnersInRange: 0,
      series: []
    },
    recentAlerts: []
  });
  const [applications, setApplications] = useState([]);
  const [applicationsCounts, setApplicationsCounts] = useState({ all: 0, pending: 0, changes_requested: 0 });
  const [applicationsLoading, setApplicationsLoading] = useState(false);
  const [appStatusFilter, setAppStatusFilter] = useState('all');
  const [appSearch, setAppSearch] = useState('');
  const [selectedApplicationId, setSelectedApplicationId] = useState(null);
  const [appFeedback, setAppFeedback] = useState({ type: '', message: '' });

  const [instructorsData, setInstructorsData] = useState([]);
  const [instructorsCounts, setInstructorsCounts] = useState({ all: 0, active: 0, paused: 0 });
  const [instructorsLoading, setInstructorsLoading] = useState(false);
  const [instructorStatusFilter, setInstructorStatusFilter] = useState('all');
  const [instructorSearch, setInstructorSearch] = useState('');
  const [selectedInstructorId, setSelectedInstructorId] = useState(null);
  const [brokenAvatars, setBrokenAvatars] = useState({});

  const [appPage, setAppPage] = useState(1);
  const [appPagination, setAppPagination] = useState(INITIAL_PAGINATION);
  const [instructorPage, setInstructorPage] = useState(1);
  const [instructorPagination, setInstructorPagination] = useState(INITIAL_PAGINATION);
  const [userPage, setUserPage] = useState(1);
  const [userPagination, setUserPagination] = useState(INITIAL_PAGINATION);
  const [coursePage, setCoursePage] = useState(1);
  const [coursePagination, setCoursePagination] = useState(INITIAL_PAGINATION);
  const [annPage, setAnnPage] = useState(1);
  const [annPagination, setAnnPagination] = useState(INITIAL_PAGINATION);
  const [activityPage, setActivityPage] = useState(1);
  const [activityPagination, setActivityPagination] = useState(INITIAL_PAGINATION);

  const [inactivityData, setInactivityData] = useState([]);
  const [inactivityCounts, setInactivityCounts] = useState({ all: 0, warning_1: 0, warning_2: 0, admin_review: 0 });
  const [inactivityThreshold, setInactivityThreshold] = useState({ months: 0, days: 30, totalDays: 30 });
  const [inactivityStatusFilter, setInactivityStatusFilter] = useState('all');
  const [inactivitySearch, setInactivitySearch] = useState('');
  const [inactivityPage, setInactivityPage] = useState(1);
  const [inactivityPagination, setInactivityPagination] = useState(INITIAL_PAGINATION);
  const [inactivityLoading, setInactivityLoading] = useState(false);
  const [showThresholdModal, setShowThresholdModal] = useState(false);
  const [thresholdMonths, setThresholdMonths] = useState(0);
  const [thresholdDays, setThresholdDays] = useState(30);
  const [thresholdError, setThresholdError] = useState('');
  const [thresholdSaving, setThresholdSaving] = useState(false);

  const [pausedMessages, setPausedMessages] = useState([]);
  const [pausedMsgSearch, setPausedMsgSearch] = useState('');
  const [pausedMsgPage, setPausedMsgPage] = useState(1);
  const [pausedMsgPagination, setPausedMsgPagination] = useState(INITIAL_PAGINATION);
  const [pausedMsgLoading, setPausedMsgLoading] = useState(false);
  const [selectedPausedMsg, setSelectedPausedMsg] = useState(null);

  const [usersData, setUsersData] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState(null);
  const [coursesData, setCoursesData] = useState([]);
  const [courseSearch, setCourseSearch] = useState('');
  const [selectedCourseDetails, setSelectedCourseDetails] = useState(null);
  const [courseDetailsLoading, setCourseDetailsLoading] = useState(false);
  const [expandedModules, setExpandedModules] = useState({});
  const [announcements, setAnnouncements] = useState([]);
  const [showCreateAnnouncement, setShowCreateAnnouncement] = useState(false);
  const [newAnnouncementTitle, setNewAnnouncementTitle] = useState('');
  const [newAnnouncementCategory, setNewAnnouncementCategory] = useState('Technology Trends');
  const [newAnnouncementMessage, setNewAnnouncementMessage] = useState('');
  const [annSubmitting, setAnnSubmitting] = useState(false);
  const [annFeedback, setAnnFeedback] = useState({ type: '', message: '' });
  const [activitiesData, setActivitiesData] = useState([]);
  const [activitiesTotalCount, setActivitiesTotalCount] = useState(0);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [activitiesError, setActivitiesError] = useState('');
  const [activitySearch, setActivitySearch] = useState('');
  const [activityTypeFilter, setActivityTypeFilter] = useState('All');

  const getAuthHeaders = useCallback(() => {
    const token = sessionStorage.getItem('upskillr_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  }, []);

  const fetchOverview = useCallback(async (range = timeframe) => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/overview?range=${range}`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) {
        setOverview({
          stats: data.stats,
          analytics: data.analytics,
          recentAlerts: (data.recentAlerts || []).slice(0, 3)
        });
      }
    } catch (err) {
      console.error('Failed to fetch admin overview:', err);
    } finally {
      setLoading(false);
    }
  }, [timeframe]);

  const fetchTabData = useCallback(async (tab, overrides = {}) => {
    try {
      if (tab === 'applications') {
        const page = overrides.page ?? appPage;
        const status = overrides.status ?? appStatusFilter;
        const search = overrides.search ?? appSearch;
        setApplicationsLoading(true);
        try {
          const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE, status, search });
          const res = await fetch(`${API_BASE}/admin/applications?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
          const data = await res.json();
          if (data.success) {
            setApplications(data.applications || []);
            setApplicationsCounts(data.counts || { all: (data.applications || []).length, pending: 0, changes_requested: 0 });
            if (data.pagination) setAppPagination(data.pagination);
          }
        } finally {
          setApplicationsLoading(false);
        }
      } else if (tab === 'instructors') {
        const page = overrides.page ?? instructorPage;
        const status = overrides.status ?? instructorStatusFilter;
        const search = overrides.search ?? instructorSearch;
        setInstructorsLoading(true);
        try {
          const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE, status, search });
          const res = await fetch(`${API_BASE}/admin/instructors?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
          const data = await res.json();
          if (data.success) {
            setInstructorsData(data.instructors || []);
            setInstructorsCounts(data.counts || { all: (data.instructors || []).length, active: 0, paused: 0 });
            if (data.pagination) setInstructorPagination(data.pagination);
          }
        } finally {
          setInstructorsLoading(false);
        }
      } else if (tab === 'users') {
        const page = overrides.page ?? userPage;
        const search = overrides.search ?? userSearch;
        const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE, search });
        const res = await fetch(`${API_BASE}/admin/users?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
        const data = await res.json();
        if (data.success) {
          setUsersData(data.learners || []);
          if (data.pagination) setUserPagination(data.pagination);
        }
      } else if (tab === 'courses') {
        const page = overrides.page ?? coursePage;
        const search = overrides.search ?? courseSearch;
        const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE, search });
        const res = await fetch(`${API_BASE}/admin/courses?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
        const data = await res.json();
        if (data.success) {
          setCoursesData(data.courses || []);
          if (data.pagination) setCoursePagination(data.pagination);
        }
      } else if (tab === 'activities') {
        const page = overrides.page ?? activityPage;
        const search = overrides.search ?? activitySearch;
        const type = overrides.type ?? activityTypeFilter;
        setActivitiesLoading(true);
        setActivitiesError('');
        try {
          const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE, search, type });
          const res = await fetch(`${API_BASE}/admin/activities?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
          const data = await res.json();
          if (data.success) {
            setActivitiesData(data.activities || []);
            setActivitiesTotalCount(data.totalCount ?? (data.activities || []).length);
            if (data.pagination) setActivityPagination(data.pagination);
          } else {
            setActivitiesError(data.message || 'Failed to load recent activities.');
          }
        } finally {
          setActivitiesLoading(false);
        }
      } else if (tab === 'inactivity') {
        const page = overrides.page ?? inactivityPage;
        const status = overrides.status ?? inactivityStatusFilter;
        const search = overrides.search ?? inactivitySearch;
        setInactivityLoading(true);
        try {
          const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE, status, search });
          const res = await fetch(`${API_BASE}/admin/inactivity?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
          const data = await res.json();
          if (data.success) {
            setInactivityData(data.instructors || []);
            if (data.counts) setInactivityCounts(data.counts);
            if (data.threshold) {
              setInactivityThreshold(data.threshold);
              setThresholdMonths(data.threshold.months ?? 0);
              setThresholdDays(data.threshold.days ?? 30);
            }
            if (data.pagination) setInactivityPagination(data.pagination);
          }
        } finally {
          setInactivityLoading(false);
        }
      } else if (tab === 'instructor-messages') {
        const page = overrides.page ?? pausedMsgPage;
        const search = overrides.search ?? pausedMsgSearch;
        setPausedMsgLoading(true);
        try {
          const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE, search });
          const res = await fetch(`${API_BASE}/admin/instructor-messages?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
          const data = await res.json();
          if (data.success) {
            setPausedMessages(data.messages || []);
            if (data.pagination) setPausedMsgPagination(data.pagination);
          }
        } finally {
          setPausedMsgLoading(false);
        }
      } else if (tab === 'announcements') {
        const page = overrides.page ?? annPage;
        const qs = new URLSearchParams({ page, limit: DEFAULT_PAGE_SIZE });
        const res = await fetch(`${API_BASE}/admin/announcements?${qs}`, { headers: getAuthHeaders(), credentials: 'include' });
        const data = await res.json();
        if (data.success && Array.isArray(data.announcements)) {
          setAnnouncements(data.announcements.map((a) => ({ ...a, id: a._id || a.id })));
          if (data.pagination) setAnnPagination(data.pagination);
        }
      }
    } catch (err) {
      console.error(`Failed to fetch ${tab}:`, err);
    }
  }, [getAuthHeaders, appPage, appStatusFilter, appSearch, instructorPage, instructorStatusFilter, instructorSearch, userPage, userSearch, coursePage, courseSearch, activityPage, activitySearch, activityTypeFilter, annPage, inactivityPage, inactivityStatusFilter, inactivitySearch, pausedMsgPage, pausedMsgSearch]);

  const openCourseDetails = async (courseId) => {
    setCourseDetailsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/admin/courses/${courseId}`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) {
        setSelectedCourseDetails(data);
        const firstModId = data.course?.modules?.[0]?._id;
        setExpandedModules(firstModId ? { [firstModId]: true } : {});
      }
    } catch (err) {
      console.error('Failed to load course details:', err);
    } finally {
      setCourseDetailsLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview(timeframe);
  }, [fetchOverview, timeframe]);

  useEffect(() => {
    if (activeTab !== 'overview') {
      fetchTabData(activeTab);
    }
  }, [activeTab, fetchTabData]);

  const activeNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];
  const { stats, analytics } = overview;

  // Build SVG polyline points for Platform Analytics
  const series = analytics.series || [];
  const maxVal = Math.max(1, ...series.map((d) => Math.max(d.enrollments, d.signups)));
  const buildPoints = (key) => {
    if (series.length === 0) return '0,160 800,160';
    return series
      .map((d, idx) => {
        const x = series.length === 1 ? 400 : (idx / (series.length - 1)) * 800;
        const y = 160 - (d[key] / maxVal) * 130;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  return (
    <div className="admin-shell">
      <aside className={`admin-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div>
          <div className="admin-brand">
            <div className="admin-brand-icon">
              <TrendingUp size={18} />
            </div>
            <div>
              <div className="admin-brand-title">UpSkillR</div>
              <div className="admin-brand-sub">ADMIN WORKSPACE</div>
            </div>
          </div>

          <div className="admin-nav-label">WORKSPACE</div>
          <nav className="admin-nav-list" aria-label="Admin workspace navigation">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`admin-nav-item ${activeTab === item.id ? 'active' : ''}`}
                  onClick={() => {
                    setActiveTab(item.id);
                    setSelectedApplicationId(null);
                    setSelectedInstructorId(null);
                    setSelectedCourseDetails(null);
                    setSidebarOpen(false);
                  }}
                >
                  <span className="admin-nav-item-left">
                    <Icon size={16} />
                    <span>{item.label}</span>
                  </span>
                  {item.id === 'applications' && stats.pendingApplications > 0 && (
                    <span className="admin-nav-badge">{stats.pendingApplications}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="admin-sidebar-footer">
          <div className="admin-profile-mini">
            <div className="admin-avatar">A</div>
            <div>
              <div className="admin-profile-name">{user?.fullName || 'Administrator'}</div>
              <div className="admin-profile-role">Admin</div>
            </div>
          </div>
          <button
            type="button"
            className="admin-logout-btn"
            onClick={onLogout}
            title="Log out"
            aria-label="Log out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button
              type="button"
              className="admin-mobile-menu-btn"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label="Toggle sidebar"
            >
              {sidebarOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="admin-breadcrumb">
              <span>Workspace</span>
              <ChevronRight size={14} />
              <span className="admin-breadcrumb-current">{activeNav.label}</span>
            </div>
          </div>

          <div className="admin-topbar-right">
            <button
              type="button"
              className="admin-refresh-btn"
              onClick={() => {
                fetchOverview(timeframe);
                if (activeTab !== 'overview') fetchTabData(activeTab);
              }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              className="admin-icon-btn"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button type="button" className="admin-icon-btn" aria-label="Notifications">
              <Bell size={16} />
            </button>
            <div className="admin-avatar" title={user?.email || 'Administrator'}>
              A
            </div>
          </div>
        </header>

        <main className="admin-content">
          {activeTab === 'overview' && (
            <>
              <div className="admin-page-header">
                <div>
                  <h1 className="admin-page-title">Overview</h1>
                  <p className="admin-page-subtitle">A clear view of your learning community.</p>
                </div>
                <div className="admin-workspace-tag">
                  <LayoutGrid size={15} />
                  <span>Admin workspace</span>
                </div>
              </div>

              <section className="admin-welcome-banner">
                <div>
                  <span className="admin-banner-pill">YOUR PLATFORM, AT A GLANCE</span>
                  <h2 className="admin-banner-title">Welcome back, Administrator.</h2>
                  <p className="admin-banner-desc">
                    A little learning. A lot of possibility. Keep your community moving forward.
                  </p>
                </div>
                <div className="admin-banner-icon-box">
                  <GraduationCap size={24} />
                </div>
              </section>

              <section className="admin-stats-grid" aria-label="Platform statistics">
                <div
                  className="admin-stat-card admin-stat-card-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveTab('users')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTab('users');
                    }
                  }}
                >
                  <div className="admin-stat-top">
                    <span className="admin-stat-label">TOTAL LEARNERS</span>
                    <Users size={16} className="admin-stat-icon" />
                  </div>
                  <div className="admin-stat-value-row">
                    <span className="admin-stat-value">{stats.totalLearners}</span>
                    <ArrowUpRight size={16} className="admin-stat-arrow" />
                  </div>
                  <span className="admin-stat-sub">Your learning community</span>
                </div>

                <div
                  className="admin-stat-card admin-stat-card-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveTab('instructors')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTab('instructors');
                    }
                  }}
                >
                  <div className="admin-stat-top">
                    <span className="admin-stat-label">INSTRUCTORS</span>
                    <UserCheck size={16} className="admin-stat-icon" />
                  </div>
                  <div className="admin-stat-value-row">
                    <span className="admin-stat-value">{stats.totalInstructors}</span>
                    <ArrowUpRight size={16} className="admin-stat-arrow" />
                  </div>
                  <span className="admin-stat-sub">{stats.verifiedInstructors} verified educators</span>
                </div>

                <div
                  className="admin-stat-card admin-stat-card-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveTab('courses')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTab('courses');
                    }
                  }}
                >
                  <div className="admin-stat-top">
                    <span className="admin-stat-label">PUBLISHED COURSES</span>
                    <BookOpen size={16} className="admin-stat-icon" />
                  </div>
                  <div className="admin-stat-value-row">
                    <span className="admin-stat-value">{stats.publishedCourses}</span>
                    <ArrowUpRight size={16} className="admin-stat-arrow" />
                  </div>
                  <span className="admin-stat-sub">{stats.totalCourses} total in catalog</span>
                </div>

                <div
                  className="admin-stat-card admin-stat-card-clickable"
                  role="button"
                  tabIndex={0}
                  onClick={() => setActiveTab('applications')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTab('applications');
                    }
                  }}
                >
                  <div className="admin-stat-top">
                    <span className="admin-stat-label">PENDING APPLICATIONS</span>
                    <Clock size={16} className="admin-stat-icon" />
                  </div>
                  <div className="admin-stat-value-row">
                    <span className={`admin-stat-value ${stats.pendingApplications > 0 ? 'highlight' : ''}`}>
                      {stats.pendingApplications}
                    </span>
                    <ArrowUpRight size={16} className="admin-stat-arrow" />
                  </div>
                  <span className="admin-stat-sub">Ready for your review</span>
                </div>
              </section>

              <section className="admin-analytics-card">
                <div className="admin-analytics-header">
                  <div>
                    <h3 className="admin-analytics-title">Platform Analytics</h3>
                    <p className="admin-analytics-sub">Cumulative signups and enrollments</p>
                  </div>
                  <div className="admin-timeframe-group" role="group" aria-label="Analytics timeframe">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        className={`admin-timeframe-btn ${timeframe === tf ? 'active' : ''}`}
                        onClick={() => setTimeframe(tf)}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="admin-analytics-meta">
                  <div className="admin-analytics-summary">
                    <span>
                      <strong>{analytics.enrollmentsInRange}</strong> enrollments
                    </span>
                    <span>·</span>
                    <span>
                      <strong>{analytics.newLearnersInRange}</strong> new learners
                    </span>
                  </div>
                  <div className="admin-legend">
                    <span className="admin-legend-item">
                      <span className="admin-dot enrollments" />
                      Enrollments
                    </span>
                    <span className="admin-legend-item">
                      <span className="admin-dot signups" />
                      Signups
                    </span>
                  </div>
                </div>

                <div className="admin-chart-wrap">
                  {series.length === 0 ? (
                    <div className="admin-alert-empty">No analytics data available for this timeframe.</div>
                  ) : (
                    <>
                      <div className="admin-chart-body">
                        <div className="admin-y-axis" aria-hidden="true">
                          {[1, 0.75, 0.5, 0.25, 0].map((ratio) => (
                            <span key={ratio}>{Math.round(maxVal * ratio)}</span>
                          ))}
                        </div>
                        <div className="admin-svg-area">
                          <svg viewBox="0 0 800 180" width="100%" height="100%" preserveAspectRatio="none">
                            <defs>
                              <linearGradient id="adminEnrollGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor="#22c55e" stopOpacity="0.28" />
                                <stop offset="100%" stopColor="#22c55e" stopOpacity="0.0" />
                              </linearGradient>
                            </defs>
                            <line x1="0" y1="160" x2="800" y2="160" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1" />
                            <line x1="0" y1="127.5" x2="800" y2="127.5" stroke="currentColor" strokeOpacity="0.06" strokeDasharray="4 4" />
                            <line x1="0" y1="95" x2="800" y2="95" stroke="currentColor" strokeOpacity="0.06" strokeDasharray="4 4" />
                            <line x1="0" y1="62.5" x2="800" y2="62.5" stroke="currentColor" strokeOpacity="0.06" strokeDasharray="4 4" />
                            <line x1="0" y1="30" x2="800" y2="30" stroke="currentColor" strokeOpacity="0.06" strokeDasharray="4 4" />
                            <polygon
                              fill="url(#adminEnrollGrad)"
                              points={`0,160 ${buildPoints('enrollments')} 800,160`}
                            />
                            <polyline
                              fill="none"
                              stroke="#94a3b8"
                              strokeWidth="2"
                              strokeDasharray="5 4"
                              points={buildPoints('signups')}
                            />
                            <polyline
                              fill="none"
                              stroke="#22c55e"
                              strokeWidth="2.5"
                              points={buildPoints('enrollments')}
                            />
                          </svg>
                        </div>
                      </div>
                      <div className="admin-x-axis">
                        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                          const idx = Math.min(series.length - 1, Math.round(ratio * (series.length - 1)));
                          return <span key={ratio}>{series[idx]?.label}</span>;
                        })}
                      </div>
                      {analytics.startDateLabel && analytics.endDateLabel && (
                        <div className="admin-chart-footer">
                          {analytics.startDateLabel} – {analytics.endDateLabel} · Live platform data
                        </div>
                      )}
                    </>
                  )}
                </div>
              </section>

              <section className="admin-alerts-card" aria-label="Recent Alerts">
                <div className="admin-alerts-header">
                  <div className="admin-alerts-title-row">
                    <h3 className="admin-analytics-title">Recent Alerts</h3>
                    <span className="admin-alerts-count">{(overview.recentAlerts || []).slice(0, 3).length}</span>
                  </div>
                  <p className="admin-analytics-sub">Important items that need your attention.</p>
                </div>

                <div className="admin-alerts-list">
                  {(overview.recentAlerts || []).slice(0, 3).length === 0 ? (
                    <div className="admin-alert-empty">No pending admin alerts right now.</div>
                  ) : (
                    (overview.recentAlerts || []).slice(0, 3).map((alert) => (
                      <div key={alert.id} className="admin-alert-row">
                        <div className="admin-alert-left">
                          <div className="admin-alert-icon">
                            <UserCheck size={16} />
                          </div>
                          <div>
                            <div className="admin-alert-title-line">
                              <span className="admin-alert-title">{alert.title}</span>
                              <span className="admin-alert-time">
                                · {new Date(alert.time).toLocaleDateString()}
                              </span>
                            </div>
                            <div className="admin-alert-subtitle">{alert.subtitle}</div>
                          </div>
                        </div>

                        <div className="admin-alert-right">
                          {alert.status && (
                            <span className="admin-alert-badge">
                              <span className="admin-alert-badge-dot" />
                              {alert.status}
                            </span>
                          )}
                          <button
                            type="button"
                            className="admin-alert-action"
                            onClick={() => setActiveTab(alert.targetTab || 'applications')}
                          >
                            <span>{alert.actionLabel || 'Review'}</span>
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          )}

          {activeTab === 'applications' && selectedApplicationId && (
            <InstructorReviewDetail
              mode="application"
              targetId={selectedApplicationId}
              getAuthHeaders={getAuthHeaders}
              onBack={() => setSelectedApplicationId(null)}
              onActionCompleted={({ action, stayInDetail, message }) => {
                fetchTabData('applications');
                fetchOverview(timeframe);
                if (action === 'approved') {
                  fetchTabData('instructors');
                }
                if (!stayInDetail) {
                  setSelectedApplicationId(null);
                  if (message) {
                    setAppFeedback({ type: 'success', message });
                  }
                }
              }}
            />
          )}

          {activeTab === 'applications' && !selectedApplicationId && (() => {
            const getInitials = (name) => {
              if (!name) return 'IN';
              const parts = name.trim().split(/\s+/);
              return parts.length >= 2
                ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
                : name.slice(0, 2).toUpperCase();
            };
            const q = appSearch.trim().toLowerCase();
            const filteredApps = applications.filter((app) => {
              const normStatus = app.normalizedStatus || (app.applicationStatus === 'submitted' ? 'pending' : app.applicationStatus);
              const matchesStatus = appStatusFilter === 'all' || normStatus === appStatusFilter;
              const name = (app.instructorId?.fullName || '').toLowerCase();
              const email = (app.instructorId?.email || '').toLowerCase();
              const matchesSearch = !q || name.includes(q) || email.includes(q);
              return matchesStatus && matchesSearch;
            });

            return (
              <div className="admin-announcements-wrap">
                <div className="admin-page-header">
                  <div>
                    <h1 className="admin-page-title">Instructor Applications</h1>
                    <p className="admin-page-subtitle">Review applicants awaiting approval or requested updates.</p>
                  </div>
                </div>

                {appFeedback.message && (
                  <div className={`admin-feedback-banner ${appFeedback.type || 'success'}`} role="status">
                    <span>{appFeedback.message}</span>
                    <button
                      type="button"
                      className="admin-feedback-close"
                      onClick={() => setAppFeedback({ type: '', message: '' })}
                      aria-label="Dismiss notification"
                    >
                      <X size={15} />
                    </button>
                  </div>
                )}

                <section className="admin-table-card">
                  <div className="admin-filter-tabs" role="tablist" aria-label="Filter applications by status">
                    <button
                      type="button"
                      className={`admin-filter-tab ${appStatusFilter === 'all' ? 'active' : ''}`}
                      onClick={() => {
                        setAppStatusFilter('all');
                        setAppPage(1);
                        fetchTabData('applications', { page: 1, status: 'all' });
                      }}
                    >
                      <span>All</span>
                      <span className="admin-filter-count">{applicationsCounts.all}</span>
                    </button>
                    <button
                      type="button"
                      className={`admin-filter-tab ${appStatusFilter === 'pending' ? 'active' : ''}`}
                      onClick={() => {
                        setAppStatusFilter('pending');
                        setAppPage(1);
                        fetchTabData('applications', { page: 1, status: 'pending' });
                      }}
                    >
                      <span>Pending</span>
                      <span className="admin-filter-count">{applicationsCounts.pending}</span>
                    </button>
                    <button
                      type="button"
                      className={`admin-filter-tab ${appStatusFilter === 'changes_requested' ? 'active' : ''}`}
                      onClick={() => {
                        setAppStatusFilter('changes_requested');
                        setAppPage(1);
                        fetchTabData('applications', { page: 1, status: 'changes_requested' });
                      }}
                    >
                      <span>Changes Requested</span>
                      <span className="admin-filter-count">{applicationsCounts.changes_requested}</span>
                    </button>
                  </div>

                  <div className="admin-users-toolbar" style={{ gap: '12px', flexWrap: 'wrap' }}>
                    <div className="admin-users-search">
                      <Search size={15} />
                      <input
                        type="text"
                        placeholder="Search by name or email..."
                        value={appSearch}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAppSearch(val);
                          setAppPage(1);
                          fetchTabData('applications', { page: 1, search: val });
                        }}
                        aria-label="Search applications"
                      />
                    </div>
                    <span className="admin-page-subtitle" style={{ margin: 0 }}>
                      {appPagination.totalRecords} {appPagination.totalRecords === 1 ? 'application' : 'applications'}
                    </span>
                  </div>

                  {applicationsLoading ? (
                    <div className="admin-alert-empty">Loading instructor applications...</div>
                  ) : (
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Instructor</th>
                          <th>Expertise</th>
                          <th>Submitted</th>
                          <th>Status</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredApps.length === 0 ? (
                          <tr>
                            <td colSpan={5}>No applications awaiting review right now.</td>
                          </tr>
                        ) : (
                          filteredApps.map((app) => {
                            const inst = app.instructorId || {};
                            const statusDisplay = getStatusDisplay(app.normalizedStatus || app.applicationStatus);
                            const skills = Array.isArray(inst.keySkills) ? inst.keySkills : [];
                            const expertiseText = skills.length > 0
                              ? skills.slice(0, 3).join(' / ')
                              : (app.coursesExpertise?.primaryCategory || app.personalInfo?.professionalTitle || '—');
                            const avatarBroken = Boolean(brokenAvatars[inst._id]);

                            return (
                              <tr key={app._id}>
                                <td>
                                  <button
                                    type="button"
                                    className="admin-row-identity-btn"
                                    onClick={() => setSelectedApplicationId(app._id)}
                                  >
                                    {inst.avatar && !avatarBroken ? (
                                      <img
                                        src={inst.avatar}
                                        alt={inst.fullName}
                                        className="admin-user-avatar-img"
                                        referrerPolicy="no-referrer"
                                        onError={() => setBrokenAvatars((prev) => ({ ...prev, [inst._id]: true }))}
                                      />
                                    ) : (
                                      <div className="admin-user-avatar-initials">{getInitials(inst.fullName)}</div>
                                    )}
                                    <div style={{ textAlign: 'left' }}>
                                      <div className="admin-user-name">{inst.fullName || 'Instructor'}</div>
                                      <div className="admin-user-email">{inst.email || '—'}</div>
                                    </div>
                                  </button>
                                </td>
                                <td>{expertiseText}</td>
                                <td>
                                  {(app.submittedAt || app.createdAt)
                                    ? new Date(app.submittedAt || app.createdAt).toLocaleDateString('en-US', {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric'
                                    })
                                    : '—'}
                                </td>
                                <td>
                                  <span className={`admin-app-badge status-${statusDisplay.key}`}>
                                    {statusDisplay.label}
                                  </span>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="admin-view-details-btn"
                                    onClick={() => setSelectedApplicationId(app._id)}
                                  >
                                    View Details
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}
                  <AdminPagination
                    pagination={appPagination}
                    onPageChange={(p) => {
                      setAppPage(p);
                      fetchTabData('applications', { page: p });
                    }}
                  />
                </section>
              </div>
            );
          })()}

          {activeTab === 'instructors' && selectedInstructorId && (
            <InstructorReviewDetail
              mode="instructor"
              targetId={selectedInstructorId}
              getAuthHeaders={getAuthHeaders}
              onBack={() => setSelectedInstructorId(null)}
              onActionCompleted={() => {
                fetchTabData('instructors');
              }}
            />
          )}

          {activeTab === 'instructors' && !selectedInstructorId && (() => {
            const getInitials = (name) => {
              if (!name) return 'IN';
              const parts = name.trim().split(/\s+/);
              return parts.length >= 2
                ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
                : name.slice(0, 2).toUpperCase();
            };
            const q = instructorSearch.trim().toLowerCase();
            const filteredInstructors = instructorsData.filter((inst) => {
              const acctStatus = inst.accountStatus === 'paused' ? 'paused' : 'active';
              const matchesStatus = instructorStatusFilter === 'all' || acctStatus === instructorStatusFilter;
              const matchesSearch =
                !q ||
                (inst.fullName || '').toLowerCase().includes(q) ||
                (inst.email || '').toLowerCase().includes(q);
              return matchesStatus && matchesSearch;
            });

            return (
              <div className="admin-announcements-wrap">
                <div className="admin-page-header">
                  <div>
                    <h1 className="admin-page-title">Instructor</h1>
                    <p className="admin-page-subtitle">Manage approved instructors, send messages, or pause/resume accounts.</p>
                  </div>
                </div>

                <section className="admin-table-card">
                  <div className="admin-filter-tabs" role="tablist" aria-label="Filter instructors by account status">
                    <button
                      type="button"
                      className={`admin-filter-tab ${instructorStatusFilter === 'all' ? 'active' : ''}`}
                      onClick={() => {
                        setInstructorStatusFilter('all');
                        setInstructorPage(1);
                        fetchTabData('instructors', { page: 1, status: 'all' });
                      }}
                    >
                      <span>All</span>
                      <span className="admin-filter-count">{instructorsCounts.all}</span>
                    </button>
                    <button
                      type="button"
                      className={`admin-filter-tab ${instructorStatusFilter === 'active' ? 'active' : ''}`}
                      onClick={() => {
                        setInstructorStatusFilter('active');
                        setInstructorPage(1);
                        fetchTabData('instructors', { page: 1, status: 'active' });
                      }}
                    >
                      <span>Active</span>
                      <span className="admin-filter-count">{instructorsCounts.active}</span>
                    </button>
                    <button
                      type="button"
                      className={`admin-filter-tab ${instructorStatusFilter === 'paused' ? 'active' : ''}`}
                      onClick={() => {
                        setInstructorStatusFilter('paused');
                        setInstructorPage(1);
                        fetchTabData('instructors', { page: 1, status: 'paused' });
                      }}
                    >
                      <span>Paused</span>
                      <span className="admin-filter-count">{instructorsCounts.paused}</span>
                    </button>
                  </div>

                  <div className="admin-users-toolbar" style={{ gap: '12px', flexWrap: 'wrap' }}>
                    <div className="admin-users-search">
                      <Search size={15} />
                      <input
                        type="text"
                        placeholder="Search approved instructors..."
                        value={instructorSearch}
                        onChange={(e) => {
                          const val = e.target.value;
                          setInstructorSearch(val);
                          setInstructorPage(1);
                          fetchTabData('instructors', { page: 1, search: val });
                        }}
                        aria-label="Search approved instructors"
                      />
                    </div>
                    <span className="admin-page-subtitle" style={{ margin: 0 }}>
                      {instructorPagination.totalRecords} {instructorPagination.totalRecords === 1 ? 'instructor' : 'instructors'}
                    </span>
                  </div>

                  {instructorsLoading ? (
                    <div className="admin-alert-empty">Loading approved instructors...</div>
                  ) : (
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Instructor Name</th>
                          <th>Email</th>
                          <th>Status</th>
                          <th>Joined Date</th>
                          <th>Account Status</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredInstructors.length === 0 ? (
                          <tr>
                            <td colSpan={6}>No approved instructors found.</td>
                          </tr>
                        ) : (
                          filteredInstructors.map((inst) => {
                            const isPaused = inst.accountStatus === 'paused';
                            const avatarBroken = Boolean(brokenAvatars[inst._id]);

                            return (
                              <tr key={inst._id}>
                                <td>
                                  <button
                                    type="button"
                                    className="admin-row-identity-btn"
                                    onClick={() => setSelectedInstructorId(inst._id)}
                                  >
                                    {inst.avatar && !avatarBroken ? (
                                      <img
                                        src={inst.avatar}
                                        alt={inst.fullName}
                                        className="admin-user-avatar-img"
                                        referrerPolicy="no-referrer"
                                        onError={() => setBrokenAvatars((prev) => ({ ...prev, [inst._id]: true }))}
                                      />
                                    ) : (
                                      <div className="admin-user-avatar-initials">{getInitials(inst.fullName)}</div>
                                    )}
                                    <div style={{ textAlign: 'left' }}>
                                      <div className="admin-user-name">{inst.fullName}</div>
                                      {inst.designation && (
                                        <div className="admin-user-email">{inst.designation}</div>
                                      )}
                                    </div>
                                  </button>
                                </td>
                                <td>{inst.email}</td>
                                <td>
                                  <span className="admin-app-badge status-approved">Approved</span>
                                </td>
                                <td>
                                  {inst.joinedDate
                                    ? new Date(inst.joinedDate).toLocaleDateString('en-US', {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric'
                                    })
                                    : '—'}
                                </td>
                                <td>
                                  <span className={`admin-app-badge account-${isPaused ? 'paused' : 'active'}`}>
                                    <span className="admin-badge-dot" />
                                    <span>{isPaused ? 'Paused' : 'Active'}</span>
                                  </span>
                                </td>
                                <td>
                                  <button
                                    type="button"
                                    className="admin-view-details-btn"
                                    onClick={() => setSelectedInstructorId(inst._id)}
                                  >
                                    View Details
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}
                  <AdminPagination
                    pagination={instructorPagination}
                    onPageChange={(p) => {
                      setInstructorPage(p);
                      fetchTabData('instructors', { page: p });
                    }}
                  />
                </section>
              </div>
            );
          })()}

          {activeTab === 'users' && (() => {
            const formatLoginMethod = (provider) => {
              if (provider === 'google') return 'Google';
              if (provider === 'github') return 'GitHub';
              return 'Email';
            };
            const getInitials = (name) => {
              if (!name) return 'L';
              const parts = name.trim().split(/\s+/);
              return parts.length >= 2
                ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
                : name.slice(0, 2).toUpperCase();
            };
            const q = userSearch.trim().toLowerCase();
            const filteredLearners = usersData.filter((u) =>
              !q ||
              (u.fullName || '').toLowerCase().includes(q) ||
              (u.email || '').toLowerCase().includes(q)
            );
            return (
              <section className="admin-table-card">
                <div className="admin-users-toolbar">
                  <div className="admin-users-search">
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Search users..."
                      value={userSearch}
                      onChange={(e) => {
                        const val = e.target.value;
                        setUserSearch(val);
                        setUserPage(1);
                        fetchTabData('users', { page: 1, search: val });
                      }}
                      aria-label="Search users"
                    />
                  </div>
                </div>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Username</th>
                      <th>Login method</th>
                      <th>Joined</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredLearners.length === 0 ? (
                      <tr><td colSpan={5}>No learners found.</td></tr>
                    ) : (
                      filteredLearners.slice(0, 10).map((u) => (
                        <tr key={u._id}>
                          <td>
                            <div className="admin-user-cell">
                              {u.avatar ? (
                                <img src={u.avatar} alt={u.fullName} className="admin-user-avatar-img" />
                              ) : (
                                <div className="admin-user-avatar-initials">{getInitials(u.fullName)}</div>
                              )}
                              <div>
                                <div className="admin-user-name">{u.fullName}</div>
                                <div className="admin-user-email">{u.email}</div>
                              </div>
                            </div>
                          </td>
                          <td>{u.username || '-'}</td>
                          <td>{formatLoginMethod(u.authProvider)}</td>
                          <td>{u.createdAt ? new Date(u.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</td>
                          <td>
                            <button
                              type="button"
                              className="admin-eye-btn"
                              onClick={() => setSelectedUser(u)}
                              aria-label={`View profile for ${u.fullName}`}
                              title="View profile"
                            >
                              <Eye size={16} />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <AdminPagination
                  pagination={userPagination}
                  onPageChange={(p) => {
                    setUserPage(p);
                    fetchTabData('users', { page: p });
                  }}
                />
              </section>
            );
          })()}

          {activeTab === 'courses' && !selectedCourseDetails && (() => {
            const q = courseSearch.trim().toLowerCase();
            const filteredCourses = coursesData.filter((c) =>
              !q ||
              (c.title || '').toLowerCase().includes(q) ||
              (c.category || '').toLowerCase().includes(q) ||
              (c.instructorId?.fullName || '').toLowerCase().includes(q)
            );
            return (
              <section className="admin-table-card">
                <div className="admin-users-toolbar">
                  <div className="admin-users-search">
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Search courses or instructors..."
                      value={courseSearch}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCourseSearch(val);
                        setCoursePage(1);
                        fetchTabData('courses', { page: 1, search: val });
                      }}
                      aria-label="Search courses"
                    />
                  </div>
                  <span className="admin-page-subtitle" style={{ margin: 0 }}>
                    {coursePagination.totalRecords} courses
                  </span>
                </div>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Course</th>
                      <th>Instructor</th>
                      <th>Enrollments</th>
                      <th>Rating</th>
                      <th>Updated</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredCourses.length === 0 ? (
                      <tr><td colSpan={6}>No courses found.</td></tr>
                    ) : (
                      filteredCourses.map((c) => (
                        <tr key={c._id}>
                          <td>
                            <div className="admin-user-cell">
                              {c.thumbnail ? (
                                <img src={c.thumbnail} alt={c.title} className="admin-course-thumb" />
                              ) : (
                                <div className="admin-course-thumb-fallback">
                                  <BookOpen size={16} />
                                </div>
                              )}
                              <div>
                                <div className="admin-user-name">{c.title}</div>
                                <div className="admin-user-email">
                                  {c.category || 'Course'}
                                  {c.certificate && (
                                    <>
                                      {' · '}
                                      <span className="admin-certificate-text">Certificate</span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td>{c.instructorId?.fullName || '—'}</td>
                          <td>{c.enrollmentCount ?? 0}</td>
                          <td>
                            <span className="admin-rating-inline">
                              <Star size={14} fill="#fbbf24" color="#fbbf24" />
                              <span>{c.avgRating > 0 ? c.avgRating.toFixed(1) : '—'}</span>
                            </span>
                          </td>
                          <td>
                            {c.updatedAt || c.createdAt
                              ? new Date(c.updatedAt || c.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                              : '—'}
                          </td>
                          <td>
                            <button
                              type="button"
                              className="admin-view-details-btn"
                              onClick={() => openCourseDetails(c._id)}
                              disabled={courseDetailsLoading}
                            >
                              View Details
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
                <AdminPagination
                  pagination={coursePagination}
                  onPageChange={(p) => {
                    setCoursePage(p);
                    fetchTabData('courses', { page: p });
                  }}
                />
              </section>
            );
          })()}

          {activeTab === 'courses' && selectedCourseDetails && (() => {
            const { course, instructorApplicationStatus, enrollmentCount, rating, latestReviews } = selectedCourseDetails;
            const modules = course?.modules || [];
            const instructor = course?.instructorId;
            return (
              <div className="admin-course-details-wrap">
                <button
                  type="button"
                  className="admin-back-link"
                  onClick={() => setSelectedCourseDetails(null)}
                >
                  <ArrowLeft size={15} />
                  <span>Back</span>
                </button>

                <h2 className="admin-page-title" style={{ fontSize: '24px' }}>Course Details</h2>

                {/* Course Information */}
                <section className="admin-cd-card admin-cd-hero">
                  <div className="admin-cd-hero-left">
                    {course.thumbnail ? (
                      <img src={course.thumbnail} alt={course.title} className="admin-cd-cover" />
                    ) : (
                      <div className="admin-cd-cover-fallback">
                        <BookOpen size={28} />
                      </div>
                    )}
                    <div className="admin-cd-course-info">
                      <div className="admin-cd-badges">
                        {course.category && <span className="admin-status-pill">{course.category}</span>}
                        {course.status && <span className="admin-cd-status-tag">{course.status}</span>}
                      </div>
                      <h3 className="admin-cd-title">{course.title}</h3>
                    </div>
                  </div>
                </section>

                {/* Instructor Information */}
                {instructor && (
                  <section className="admin-cd-card admin-cd-instructor-section">
                    <div className="admin-cd-instructor-box">
                      <div className="admin-user-cell">
                        {instructor.avatar ? (
                          <img src={instructor.avatar} alt={instructor.fullName} className="admin-user-avatar-img" />
                        ) : (
                          <div className="admin-user-avatar-initials">
                            {(instructor.fullName || 'I').slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="admin-cd-instructor-meta">
                          <div className="admin-user-name">{instructor.fullName}</div>
                          <div className="admin-user-email">{instructor.designation || instructor.email}</div>
                        </div>
                      </div>
                      {instructorApplicationStatus && (
                        <button
                          type="button"
                          className="admin-view-details-btn"
                          onClick={() => {
                            setSelectedCourseDetails(null);
                            if (instructorApplicationStatus === 'approved') {
                              setActiveTab('instructors');
                              setSelectedInstructorId(instructor._id);
                            } else {
                              setActiveTab('applications');
                              setSelectedApplicationId(instructor._id);
                            }
                          }}
                        >
                          View Instructor Profile
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {/* Course Statistics */}
                <section className="admin-stats-grid">
                  <div className="admin-stat-card">
                    <div className="admin-stat-top">
                      <span className="admin-stat-label">CERTIFICATE</span>
                      <Award size={16} className="admin-stat-icon" />
                    </div>
                    <div className="admin-stat-value" style={{ fontSize: '20px' }}>
                      {course.certificate ? 'Included' : 'Not included'}
                    </div>
                  </div>
                  <div className="admin-stat-card">
                    <div className="admin-stat-top">
                      <span className="admin-stat-label">ENROLLMENTS</span>
                      <Users size={16} className="admin-stat-icon" />
                    </div>
                    <div className="admin-stat-value">{enrollmentCount ?? 0}</div>
                  </div>
                  <div className="admin-stat-card">
                    <div className="admin-stat-top">
                      <span className="admin-stat-label">MODULES</span>
                      <BookOpen size={16} className="admin-stat-icon" />
                    </div>
                    <div className="admin-stat-value">{modules.length}</div>
                  </div>
                  <div className="admin-stat-card">
                    <div className="admin-stat-top">
                      <span className="admin-stat-label">UPDATED</span>
                      <Clock size={16} className="admin-stat-icon" />
                    </div>
                    <div className="admin-stat-value" style={{ fontSize: '18px' }}>
                      {course.updatedAt || course.createdAt
                        ? new Date(course.updatedAt || course.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                        : '—'}
                    </div>
                  </div>
                </section>

                {/* Course Rating */}
                <section className="admin-cd-card">
                  <h3 className="admin-analytics-title" style={{ marginBottom: '16px' }}>Course Rating</h3>
                  <div className="admin-cd-rating-grid">
                    <div className="admin-cd-rating-summary">
                      <div className="admin-cd-rating-big">
                        {rating.totalReviews > 0 ? rating.average.toFixed(1) : '0.0'}
                        <span> / 5</span>
                      </div>
                      <div className="admin-cd-stars">
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            size={16}
                            fill={s <= Math.round(rating.average) ? '#fbbf24' : 'none'}
                            color={s <= Math.round(rating.average) ? '#fbbf24' : '#6b7c73'}
                          />
                        ))}
                      </div>
                      <div className="admin-page-subtitle" style={{ marginTop: '6px' }}>
                        {rating.totalReviews} {rating.totalReviews === 1 ? 'review' : 'reviews'}
                      </div>
                    </div>

                    <div className="admin-cd-rating-bars">
                      {[5, 4, 3, 2, 1].map((star) => {
                        const count = rating.distribution?.[star] || 0;
                        const pct = rating.totalReviews > 0 ? (count / rating.totalReviews) * 100 : 0;
                        return (
                          <div key={star} className="admin-cd-bar-row">
                            <span className="admin-cd-bar-label">{star} stars</span>
                            <div className="admin-cd-bar-track">
                              <div className="admin-cd-bar-fill" style={{ width: `${pct}%` }} />
                            </div>
                            <span className="admin-cd-bar-count">{count}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </section>

                {/* Course Reviews (Max 3, no visibility filter) */}
                <section className="admin-cd-card">
                  <h3 className="admin-analytics-title" style={{ marginBottom: '14px' }}>Course Reviews</h3>
                  {!latestReviews || latestReviews.length === 0 ? (
                    <div className="admin-cd-empty-reviews">
                      <MessageSquare size={24} />
                      <div className="admin-user-name">No reviews yet</div>
                      <div className="admin-user-email">Learner feedback for this course will appear here.</div>
                    </div>
                  ) : (
                    <div className="admin-cd-reviews-list">
                      {latestReviews.slice(0, 3).map((rev) => (
                        <div key={rev._id} className="admin-cd-review-row">
                          <div className="admin-cd-review-top">
                            <div className="admin-user-cell">
                              {rev.learnerId?.avatar ? (
                                <img src={rev.learnerId.avatar} alt={rev.learnerId.fullName} className="admin-user-avatar-img" />
                              ) : (
                                <div className="admin-user-avatar-initials">
                                  {(rev.learnerId?.fullName || 'L').slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              <div>
                                <div className="admin-user-name">{rev.learnerId?.fullName || 'Learner'}</div>
                                <div className="admin-user-email">
                                  {rev.createdAt ? new Date(rev.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}
                                </div>
                              </div>
                            </div>
                            <span className="admin-rating-inline">
                              <Star size={14} fill="#fbbf24" color="#fbbf24" />
                              <span>{rev.rating}</span>
                            </span>
                          </div>
                          {(rev.feedback || rev.comment || rev.review) && (
                            <p className="admin-cd-review-text">{rev.feedback || rev.comment || rev.review}</p>
                          )}
                          {Array.isArray(rev.tags) && rev.tags.length > 0 && (
                            <div className="admin-cd-review-tags">
                              {rev.tags.map((tag, tIdx) => (
                                <span key={tIdx} className="admin-cd-review-tag">{tag}</span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                {/* Course Curriculum (Read-Only) */}
                <section className="admin-cd-card">
                  <h3 className="admin-analytics-title" style={{ marginBottom: '14px' }}>Course Curriculum</h3>
                  {modules.length === 0 ? (
                    <div className="admin-alert-empty">No modules added to this course yet.</div>
                  ) : (
                    <div className="admin-cd-curriculum-list">
                      {modules.map((mod, mIdx) => {
                        const isOpen = !!expandedModules[mod._id];
                        const lessons = mod.lessons || [];
                        const quizzes = mod.quizzes || mod.knowledgeChecks || [];
                        return (
                          <div key={mod._id || mIdx} className="admin-cd-module">
                            <button
                              type="button"
                              className="admin-cd-module-header"
                              onClick={() => setExpandedModules((prev) => ({ ...prev, [mod._id]: !prev[mod._id] }))}
                            >
                              <span>Module {mIdx + 1}: {mod.title}</span>
                              <ChevronDown size={16} className={isOpen ? 'rotated' : ''} />
                            </button>
                            {isOpen && (
                              <div className="admin-cd-module-body">
                                {lessons.map((lesson, lIdx) => (
                                  <div key={lesson._id || lIdx} className="admin-cd-lesson-row">
                                    <FileText size={14} />
                                    <span>Lesson {lIdx + 1} · {lesson.title}</span>
                                  </div>
                                ))}
                                {quizzes.map((quiz, qIdx) => (
                                  <div key={quiz._id || qIdx} className="admin-cd-lesson-row">
                                    <HelpCircle size={14} />
                                    <span>
                                      Knowledge check{quiz.questions ? ` · ${quiz.questions.length} questions` : ''}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            );
          })()}

          {activeTab === 'announcements' && (
            <div className="admin-announcements-wrap">
              <div className="admin-page-header">
                <div>
                  <h1 className="admin-page-title">Announcements</h1>
                  <p className="admin-page-subtitle">Keep your community informed, simply.</p>
                </div>
                <button
                  type="button"
                  className="admin-create-ann-btn"
                  onClick={() => {
                    setAnnFeedback({ type: '', message: '' });
                    setShowCreateAnnouncement(true);
                  }}
                >
                  <Plus size={16} />
                  <span>Create Announcement</span>
                </button>
              </div>

              {annFeedback.message && (
                <div
                  className="admin-alert-empty"
                  style={{
                    padding: '12px 16px',
                    borderRadius: '10px',
                    border: `1px solid ${annFeedback.type === 'error' ? 'rgba(239,68,68,0.35)' : 'rgba(34,197,94,0.35)'}`,
                    color: annFeedback.type === 'error' ? '#f87171' : '#4ade80'
                  }}
                >
                  {annFeedback.message}
                </div>
              )}

              <section className="admin-cd-card">
                <div className="admin-alerts-header">
                  <div className="admin-alerts-title-row">
                    <h2 className="admin-analytics-title">Announcements</h2>
                    <span className="admin-alerts-count">{announcements.length}</span>
                  </div>
                  <p className="admin-analytics-sub">Manage announcements broadcasted across the platform.</p>
                </div>

                <div className="admin-ann-list">
                  {announcements.map((ann) => (
                    <div key={ann.id} className="admin-ann-row">
                      <div className="admin-ann-left">
                        <div className="admin-ann-icon">
                          <Megaphone size={18} />
                        </div>
                        <div className="admin-ann-content">
                          <div className="admin-ann-title-line">
                            <span className="admin-ann-title">{ann.title}</span>
                            <span className="admin-ann-dot-pill" title="Active">
                              <span className="admin-ann-dot" />
                            </span>
                          </div>
                          <p className="admin-ann-message">{ann.message}</p>
                          <div className="admin-ann-meta">
                            {ann.category ? `${ann.category} · ` : ''}{ann.audience || 'All users'}
                          </div>
                        </div>
                      </div>

                      <div className="admin-ann-actions">
                        <button
                          type="button"
                          className="admin-ann-delete-btn"
                          onClick={async () => {
                            const targetId = ann._id || ann.id;
                            setAnnFeedback({ type: '', message: '' });
                            try {
                              const res = await fetch(`${API_BASE}/admin/announcements/${targetId}`, {
                                method: 'DELETE',
                                headers: getAuthHeaders(),
                                credentials: 'include'
                              });
                              const data = await res.json();
                              if (!res.ok || !data.success) {
                                setAnnFeedback({ type: 'error', message: data.message || 'Failed to delete announcement.' });
                                return;
                              }
                              setAnnouncements((prev) => prev.filter((item) => (item._id || item.id) !== targetId));
                              setAnnFeedback({ type: 'success', message: data.message || 'Announcement deleted successfully.' });
                            } catch (err) {
                              setAnnFeedback({ type: 'error', message: 'Network error while deleting announcement.' });
                            }
                          }}
                          aria-label={`Delete ${ann.title}`}
                          title="Delete announcement"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <AdminPagination
                  pagination={annPagination}
                  onPageChange={(p) => {
                    setAnnPage(p);
                    fetchTabData('announcements', { page: p });
                  }}
                />
              </section>
            </div>
          )}

          {activeTab === 'contests' && <AdminWeeklyContests />}

          {activeTab === 'activities' && (() => {
            const q = activitySearch.trim().toLowerCase();
            const filteredActivities = activitiesData.filter((act) => {
              const matchesType = activityTypeFilter === 'All' || act.type === activityTypeFilter;
              const matchesSearch =
                !q ||
                (act.action || '').toLowerCase().includes(q) ||
                (act.adminName || '').toLowerCase().includes(q) ||
                (act.target || '').toLowerCase().includes(q) ||
                (act.type || '').toLowerCase().includes(q);
              return matchesType && matchesSearch;
            });
            return (
              <div className="admin-announcements-wrap">
                <div className="admin-page-header">
                  <div>
                    <h1 className="admin-page-title">Recent Activities</h1>
                    <p className="admin-page-subtitle">A read-only history of admin actions.</p>
                  </div>
                  <div className="admin-workspace-tag">
                    <Activity size={15} />
                    <span>{activitiesTotalCount} recorded actions</span>
                  </div>
                </div>

                <section className="admin-table-card">
                  <div className="admin-users-toolbar" style={{ gap: '12px', flexWrap: 'wrap' }}>
                    <div className="admin-users-search">
                      <Search size={15} />
                      <input
                        type="text"
                        placeholder="Search actions, people, or targets..."
                        value={activitySearch}
                        onChange={(e) => {
                          const val = e.target.value;
                          setActivitySearch(val);
                          setActivityPage(1);
                          fetchTabData('activities', { page: 1, search: val });
                        }}
                        aria-label="Search activities"
                      />
                    </div>
                    <select
                      className="admin-activity-filter-select"
                      value={activityTypeFilter}
                      onChange={(e) => {
                        const val = e.target.value;
                        setActivityTypeFilter(val);
                        setActivityPage(1);
                        fetchTabData('activities', { page: 1, type: val });
                      }}
                      aria-label="Filter by action type"
                    >
                      <option value="All">All actions</option>
                      <option value="Instructor">Instructor</option>
                      <option value="Student">Student</option>
                      <option value="Application">Application</option>
                      <option value="Course">Course</option>
                      <option value="Configuration">Configuration</option>
                    </select>
                  </div>

                  {activitiesLoading ? (
                    <div className="admin-alert-empty">Loading recent activities...</div>
                  ) : activitiesError ? (
                    <div className="admin-alert-empty" style={{ color: '#f87171' }}>{activitiesError}</div>
                  ) : (
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Time</th>
                          <th>Admin</th>
                          <th>Action</th>
                          <th>Type</th>
                          <th>Target</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredActivities.length === 0 ? (
                          <tr>
                            <td colSpan={5}>No recorded admin activities found.</td>
                          </tr>
                        ) : (
                          filteredActivities.map((act) => (
                            <tr key={act._id}>
                              <td>
                                <div className="admin-user-name" style={{ fontSize: '13px', fontWeight: 500 }}>
                                  {act.createdAt
                                    ? new Date(act.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                                    : '—'}
                                </div>
                                <div className="admin-user-email">
                                  {act.createdAt
                                    ? new Date(act.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
                                    : ''}
                                </div>
                              </td>
                              <td>{act.adminName || 'Administrator'}</td>
                              <td style={{ fontWeight: 600 }}>{act.action}</td>
                              <td>
                                <span className="admin-activity-type-pill">
                                  <span className="admin-activity-type-dot" />
                                  {act.type}
                                </span>
                              </td>
                              <td>{act.target}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  )}
                  <AdminPagination
                    pagination={activityPagination}
                    onPageChange={(p) => {
                      setActivityPage(p);
                      fetchTabData('activities', { page: p });
                    }}
                  />
                </section>
              </div>
            );
          })()}

          {activeTab === 'inactivity' && (() => {
            const getInitials = (name) => {
              if (!name) return 'IN';
              const parts = name.trim().split(/\s+/);
              return parts.length >= 2
                ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
                : name.slice(0, 2).toUpperCase();
            };
            const thresholdLabel = [
              inactivityThreshold.months > 0 ? `${inactivityThreshold.months}m` : '',
              inactivityThreshold.days > 0 ? `${inactivityThreshold.days}d` : ''
            ].filter(Boolean).join(' ') || `${inactivityThreshold.totalDays}d`;

            return (
              <div className="admin-announcements-wrap">
                <div className="admin-page-header">
                  <div>
                    <h1 className="admin-page-title">Inactivity monitoring</h1>
                    <p className="admin-page-subtitle">
                      Automated course-content inactivity tracking and two-warning account pausing.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="admin-btn-secondary-action"
                    onClick={() => {
                      setThresholdMonths(inactivityThreshold.months ?? 0);
                      setThresholdDays(inactivityThreshold.days ?? 30);
                      setThresholdError('');
                      setShowThresholdModal(true);
                    }}
                  >
                    <Sliders size={15} />
                    <span>Configure Thresholds</span>
                  </button>
                </div>

                <section className="admin-table-card">
                  <div className="admin-filter-tabs" role="tablist" aria-label="Filter by inactivity stage">
                    {[
                      { id: 'all', label: 'All', count: inactivityCounts.all },
                      { id: 'warning_1', label: 'Warning 1', count: inactivityCounts.warning_1 },
                      { id: 'warning_2', label: 'Warning 2', count: inactivityCounts.warning_2 },
                      { id: 'admin_review', label: 'Admin Review', count: inactivityCounts.admin_review }
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`admin-filter-tab ${inactivityStatusFilter === t.id ? 'active' : ''}`}
                        onClick={() => {
                          setInactivityStatusFilter(t.id);
                          setInactivityPage(1);
                          fetchTabData('inactivity', { page: 1, status: t.id });
                        }}
                      >
                        <span>{t.label}</span>
                        <span className="admin-filter-count">{t.count ?? 0}</span>
                      </button>
                    ))}
                  </div>

                  <div className="admin-users-toolbar" style={{ gap: '12px', flexWrap: 'wrap' }}>
                    <div className="admin-users-search">
                      <Search size={15} />
                      <input
                        type="text"
                        placeholder="Search by instructor name or email..."
                        value={inactivitySearch}
                        onChange={(e) => {
                          const val = e.target.value;
                          setInactivitySearch(val);
                          setInactivityPage(1);
                          fetchTabData('inactivity', { page: 1, search: val });
                        }}
                        aria-label="Search inactivity instructors"
                      />
                    </div>
                    <span className="admin-page-subtitle" style={{ margin: 0 }}>
                      {inactivityPagination.totalRecords} instructors · Threshold: {thresholdLabel} ({inactivityThreshold.totalDays} days)
                    </span>
                  </div>

                  {inactivityLoading ? (
                    <div className="admin-alert-empty">Loading inactivity monitoring...</div>
                  ) : (
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Instructor</th>
                          <th>Last Active</th>
                          <th>Inactive Days</th>
                          <th>Warnings Sent</th>
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inactivityData.length === 0 ? (
                          <tr>
                            <td colSpan={5}>No instructors match the selected filter.</td>
                          </tr>
                        ) : (
                          inactivityData.map((inst) => {
                            const avatarBroken = Boolean(brokenAvatars[inst._id]);
                            return (
                              <tr key={inst._id}>
                                <td>
                                  <div className="admin-user-cell">
                                    {inst.avatar && !avatarBroken ? (
                                      <img
                                        src={inst.avatar}
                                        alt={inst.fullName}
                                        className="admin-user-avatar-img"
                                        referrerPolicy="no-referrer"
                                        onError={() => setBrokenAvatars((prev) => ({ ...prev, [inst._id]: true }))}
                                      />
                                    ) : (
                                      <div className="admin-user-avatar-initials">{getInitials(inst.fullName)}</div>
                                    )}
                                    <div>
                                      <div className="admin-user-name">{inst.fullName}</div>
                                      <div className="admin-user-email">{inst.email}</div>
                                    </div>
                                  </div>
                                </td>
                                <td>
                                  {inst.lastActiveAt
                                    ? new Date(inst.lastActiveAt).toLocaleDateString('en-US', {
                                      month: 'short',
                                      day: 'numeric',
                                      year: 'numeric'
                                    })
                                    : '—'}
                                </td>
                                <td>{inst.inactiveDays} days</td>
                                <td>{inst.warningsSent ?? 0}/2</td>
                                <td>
                                  <button
                                    type="button"
                                    className="admin-view-details-btn"
                                    onClick={() => {
                                      setActiveTab('instructors');
                                      setSelectedInstructorId(inst._id);
                                    }}
                                  >
                                    Review
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  )}
                  <AdminPagination
                    pagination={inactivityPagination}
                    onPageChange={(p) => {
                      setInactivityPage(p);
                      fetchTabData('inactivity', { page: p });
                    }}
                  />
                </section>
              </div>
            );
          })()}

          {activeTab === 'instructor-messages' && (
            <div className="admin-announcements-wrap">
              <div className="admin-page-header">
                <div>
                  <h1 className="admin-page-title">Instructor Messages</h1>
                  <p className="admin-page-subtitle">Read-only messages submitted by paused instructors.</p>
                </div>
              </div>

              <section className="admin-table-card">
                <div className="admin-users-toolbar" style={{ gap: '12px', flexWrap: 'wrap' }}>
                  <div className="admin-users-search">
                    <Search size={15} />
                    <input
                      type="text"
                      placeholder="Search by instructor, email, or subject..."
                      value={pausedMsgSearch}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPausedMsgSearch(val);
                        setPausedMsgPage(1);
                        fetchTabData('instructor-messages', { page: 1, search: val });
                      }}
                      aria-label="Search instructor messages"
                    />
                  </div>
                  <span className="admin-page-subtitle" style={{ margin: 0 }}>
                    {pausedMsgPagination.totalRecords} {pausedMsgPagination.totalRecords === 1 ? 'message' : 'messages'}
                  </span>
                </div>

                {pausedMsgLoading ? (
                  <div className="admin-alert-empty">Loading instructor messages...</div>
                ) : (
                  <table className="admin-table">
                    <thead>
                      <tr>
                        <th>Instructor</th>
                        <th>Subject</th>
                        <th>Message</th>
                        <th>Received</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pausedMessages.length === 0 ? (
                        <tr>
                          <td colSpan={5}>No messages from paused instructors yet.</td>
                        </tr>
                      ) : (
                        pausedMessages.map((msg) => (
                          <tr key={msg._id}>
                            <td>
                              <div className="admin-user-name">{msg.senderName || 'Instructor'}</div>
                              <div className="admin-user-email">{msg.senderEmail || '—'}</div>
                            </td>
                            <td style={{ fontWeight: 600 }}>{msg.subject || '—'}</td>
                            <td style={{ maxWidth: '320px' }}>
                              <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {msg.message}
                              </div>
                            </td>
                            <td>
                              {msg.createdAt
                                ? new Date(msg.createdAt).toLocaleString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric',
                                  hour: '2-digit',
                                  minute: '2-digit'
                                })
                                : '—'}
                            </td>
                            <td>
                              <button
                                type="button"
                                className="admin-view-details-btn"
                                onClick={() => setSelectedPausedMsg(msg)}
                              >
                                Read
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}
                <AdminPagination
                  pagination={pausedMsgPagination}
                  onPageChange={(p) => {
                    setPausedMsgPage(p);
                    fetchTabData('instructor-messages', { page: p });
                  }}
                />
              </section>
            </div>
          )}
        </main>
      </div>

      {selectedUser && (
        <div
          className="admin-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-user-profile-title"
          onClick={() => setSelectedUser(null)}
        >
          <div className="admin-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 id="admin-user-profile-title" className="admin-modal-title">User profile</h2>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setSelectedUser(null)}
                aria-label="Close user profile"
              >
                <X size={18} />
              </button>
            </div>

            <div className="admin-modal-body">
              <button
                type="button"
                className="admin-back-link"
                onClick={() => setSelectedUser(null)}
              >
                <ArrowLeft size={14} />
                <span>Back to users</span>
              </button>

              <div className="admin-modal-user-hero">
                {selectedUser.avatar ? (
                  <img src={selectedUser.avatar} alt={selectedUser.fullName} className="admin-modal-avatar-img" />
                ) : (
                  <div className="admin-modal-avatar-initials">
                    {(selectedUser.fullName || 'L').trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="admin-modal-user-name">{selectedUser.fullName}</div>
                  <div className="admin-modal-user-email">{selectedUser.email}</div>
                  <span className="admin-modal-status-pill">
                    <span className="admin-modal-status-dot" />
                    {selectedUser.deletionStatus === 'pending_deletion' ? 'Pending deletion' : 'Active'}
                  </span>
                </div>
              </div>

              <div className="admin-modal-meta-grid">
                <div>
                  <div className="admin-modal-meta-label">Role</div>
                  <div className="admin-modal-meta-value">Learner</div>
                </div>
                <div>
                  <div className="admin-modal-meta-label">Login method</div>
                  <div className="admin-modal-meta-value">
                    {selectedUser.authProvider === 'google'
                      ? 'Google'
                      : selectedUser.authProvider === 'github'
                        ? 'GitHub'
                        : 'Email'}
                  </div>
                </div>
                <div>
                  <div className="admin-modal-meta-label">Joined</div>
                  <div className="admin-modal-meta-value">
                    {selectedUser.createdAt
                      ? new Date(selectedUser.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="admin-modal-meta-label">Email verification</div>
                  <div className="admin-modal-meta-value">
                    {selectedUser.isVerified ? 'Verified' : 'Unverified'}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Configure Inactivity Thresholds Modal */}
      {showThresholdModal && (
        <div
          className="admin-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-threshold-title"
          onClick={() => setShowThresholdModal(false)}
        >
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 id="admin-threshold-title" className="admin-modal-title">Configure Inactivity Thresholds</h2>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setShowThresholdModal(false)}
                aria-label="Close threshold modal"
              >
                <X size={18} />
              </button>
            </div>
            <form
              className="admin-modal-body"
              onSubmit={async (e) => {
                e.preventDefault();
                setThresholdError('');
                const m = Number(thresholdMonths);
                const d = Number(thresholdDays);
                if (!Number.isInteger(m) || !Number.isInteger(d) || m < 0 || d < 0) {
                  setThresholdError('Months and days must be non-negative whole numbers.');
                  return;
                }
                if (m > 12 || d > 365) {
                  setThresholdError('Months must be 0–12 and days must be 0–365.');
                  return;
                }
                if (m === 0 && d === 0) {
                  setThresholdError('Both months and days cannot be 0.');
                  return;
                }
                if (m * 30 + d > 365) {
                  setThresholdError('Combined threshold duration must not exceed 365 days (1 year).');
                  return;
                }
                setThresholdSaving(true);
                try {
                  const res = await fetch(`${API_BASE}/admin/inactivity/config`, {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
                    credentials: 'include',
                    body: JSON.stringify({ months: m, days: d })
                  });
                  const data = await res.json();
                  if (!res.ok || !data.success) {
                    setThresholdError(data.message || 'Failed to update threshold.');
                    return;
                  }
                  setShowThresholdModal(false);
                  fetchTabData('inactivity');
                } catch (err) {
                  setThresholdError('Network error while saving threshold.');
                } finally {
                  setThresholdSaving(false);
                }
              }}
            >
              <p className="admin-dialog-desc">
                Set the inactivity duration before Warning 1 and Warning 2 (auto-pause) are triggered. Maximum combined duration: 365 days.
              </p>
              {thresholdError && (
                <div className="admin-feedback-banner error" role="alert">
                  <span>{thresholdError}</span>
                </div>
              )}
              <div className="admin-kv-grid">
                <div className="admin-form-group">
                  <label htmlFor="threshold-months" className="admin-form-label">Months (0–12)</label>
                  <input
                    id="threshold-months"
                    type="number"
                    min={0}
                    max={12}
                    className="admin-form-input"
                    value={thresholdMonths}
                    onChange={(e) => setThresholdMonths(e.target.value)}
                  />
                </div>
                <div className="admin-form-group">
                  <label htmlFor="threshold-days" className="admin-form-label">Days (0–365)</label>
                  <input
                    id="threshold-days"
                    type="number"
                    min={0}
                    max={365}
                    className="admin-form-input"
                    value={thresholdDays}
                    onChange={(e) => setThresholdDays(e.target.value)}
                  />
                </div>
              </div>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setShowThresholdModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn-approve" disabled={thresholdSaving}>
                  <span>{thresholdSaving ? 'Saving...' : 'Save Threshold'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Read-Only Paused Instructor Message Modal */}
      {selectedPausedMsg && (
        <div
          className="admin-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-paused-msg-title"
          onClick={() => setSelectedPausedMsg(null)}
        >
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 id="admin-paused-msg-title" className="admin-modal-title">Instructor Message (Read-Only)</h2>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setSelectedPausedMsg(null)}
                aria-label="Close message"
              >
                <X size={18} />
              </button>
            </div>
            <div className="admin-modal-body">
              <div className="admin-kv-grid">
                <div className="admin-kv-item">
                  <span className="admin-kv-label">Instructor Name</span>
                  <span className="admin-kv-value">{selectedPausedMsg.senderName || 'Instructor'}</span>
                </div>
                <div className="admin-kv-item">
                  <span className="admin-kv-label">Instructor Email</span>
                  <span className="admin-kv-value">{selectedPausedMsg.senderEmail || '—'}</span>
                </div>
                <div className="admin-kv-item full">
                  <span className="admin-kv-label">Received</span>
                  <span className="admin-kv-value">
                    {selectedPausedMsg.createdAt ? new Date(selectedPausedMsg.createdAt).toLocaleString() : '—'}
                  </span>
                </div>
                <div className="admin-kv-item full">
                  <span className="admin-kv-label">Subject</span>
                  <span className="admin-kv-value">{selectedPausedMsg.subject || '—'}</span>
                </div>
                <div className="admin-kv-item full">
                  <span className="admin-kv-label">Message</span>
                  <p className="admin-bio-paragraph" style={{ marginTop: '4px' }}>
                    {selectedPausedMsg.message}
                  </p>
                </div>
              </div>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setSelectedPausedMsg(null)}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreateAnnouncement && (
        <div
          className="admin-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="admin-create-ann-title"
          onClick={() => setShowCreateAnnouncement(false)}
        >
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 id="admin-create-ann-title" className="admin-modal-title">Create Announcement</h2>
              <button
                type="button"
                className="admin-modal-close"
                onClick={() => setShowCreateAnnouncement(false)}
                aria-label="Close create announcement modal"
              >
                <X size={18} />
              </button>
            </div>

            <form
              className="admin-modal-body"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!newAnnouncementTitle.trim() || !newAnnouncementMessage.trim()) return;
                setAnnSubmitting(true);
                setAnnFeedback({ type: '', message: '' });
                try {
                  const res = await fetch(`${API_BASE}/admin/announcements`, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      ...getAuthHeaders()
                    },
                    credentials: 'include',
                    body: JSON.stringify({
                      title: newAnnouncementTitle.trim(),
                      category: newAnnouncementCategory,
                      message: newAnnouncementMessage.trim()
                    })
                  });
                  const data = await res.json();
                  if (!res.ok || !data.success) {
                    setAnnFeedback({ type: 'error', message: data.message || 'Failed to publish announcement.' });
                    return;
                  }
                  const saved = data.announcement;
                  setAnnouncements((prev) => [{ ...saved, id: saved._id || `ann-${Date.now()}` }, ...prev]);
                  setNewAnnouncementTitle('');
                  setNewAnnouncementCategory('Technology Trends');
                  setNewAnnouncementMessage('');
                  setShowCreateAnnouncement(false);
                  setAnnFeedback({ type: 'success', message: data.message || 'Announcement published successfully.' });
                } catch (err) {
                  setAnnFeedback({ type: 'error', message: 'Network error while publishing announcement.' });
                } finally {
                  setAnnSubmitting(false);
                }
              }}
            >
              <div className="admin-form-group">
                <label htmlFor="ann-title-input" className="admin-form-label">Title</label>
                <input
                  id="ann-title-input"
                  type="text"
                  className="admin-form-input"
                  placeholder="A clear, helpful title"
                  value={newAnnouncementTitle}
                  onChange={(e) => setNewAnnouncementTitle(e.target.value)}
                  required
                />
              </div>

              <div className="admin-form-group">
                <label htmlFor="ann-category-input" className="admin-form-label">Category</label>
                <select
                  id="ann-category-input"
                  className="admin-form-select"
                  value={newAnnouncementCategory}
                  onChange={(e) => setNewAnnouncementCategory(e.target.value)}
                >
                  <option value="Technology Trends">Technology Trends</option>
                  <option value="Upcoming Courses">Upcoming Courses</option>
                  <option value="AI & Machine Learning">AI & Machine Learning</option>
                  <option value="Web Development">Web Development</option>
                  <option value="Cybersecurity">Cybersecurity</option>
                  <option value="Cloud & DevOps">Cloud & DevOps</option>
                  <option value="Career & Industry">Career & Industry</option>
                </select>
              </div>

              <div className="admin-form-group">
                <label htmlFor="ann-message-input" className="admin-form-label">Message</label>
                <textarea
                  id="ann-message-input"
                  className="admin-form-textarea"
                  rows={4}
                  placeholder="What would you like to share?"
                  value={newAnnouncementMessage}
                  onChange={(e) => setNewAnnouncementMessage(e.target.value)}
                  required
                />
              </div>

              <div className="admin-modal-footer-actions">
                <button
                  type="button"
                  className="admin-btn-cancel"
                  onClick={() => setShowCreateAnnouncement(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="admin-btn-publish" disabled={annSubmitting}>
                  <Send size={14} />
                  <span>{annSubmitting ? 'Publishing...' : 'Publish announcement'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
