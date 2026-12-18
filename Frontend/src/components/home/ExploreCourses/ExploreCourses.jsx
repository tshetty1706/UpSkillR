import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE, BACKEND_URL } from '../../../config/api';
import { trackedFetch } from '../../../lib/queryClient';
import { useDebounce } from '../../../hooks/useDebounce';
import { CoursePageSkeleton } from '../../common/Skeleton/SkeletonLoaders';
import {
  BookOpen, Search, Sparkles, Tag, BarChart2, ArrowUpDown, ChevronRight, X
} from 'lucide-react';
import './ExploreCourses.css';
import { useToast } from '../../../context/ToastContext';
import exploreCoursesSvg from '../../../assets/illustrations/explore_courses.svg?raw';
import { CourseCard } from '../../common/CourseCard/CourseCard';
import { recordCourseReturnUrl } from '../../../utils/navigationHelper';

export const ExploreCourses = () => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 250);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedPrice, setSelectedPrice] = useState('all');
  const [sortBy, setSortBy] = useState('relevant');
  const [bookmarksMap, setBookmarksMap] = useState({});
  const categoryScrollRef = useRef(null);

  const handleNavigateToCourse = (courseId) => {
    recordCourseReturnUrl(window.location.pathname + window.location.search);
    const path = `/courses/${courseId}`;
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
  };

  useEffect(() => {
    const handleUrlQuery = () => {
      const params = new URLSearchParams(window.location.search);
      const searchParam = params.get('search') || params.get('instructor');
      setSearchQuery(searchParam || '');
    };

    handleUrlQuery();

    window.addEventListener('popstate', handleUrlQuery);
    window.addEventListener('upskillr_navigate', handleUrlQuery);

    return () => {
      window.removeEventListener('popstate', handleUrlQuery);
      window.removeEventListener('upskillr_navigate', handleUrlQuery);
    };
  }, []);

  const { data: courses = [], isLoading: loading } = useQuery({
    queryKey: ['courses', 'published'],
    staleTime: 60 * 1000,
    queryFn: async () => {
      const response = await trackedFetch(`${API_BASE}/courses/published`);
      const data = await response.json();
      return data.success && Array.isArray(data.courses) ? data.courses : [];
    }
  });

  const token = typeof window !== 'undefined' ? sessionStorage.getItem('upskillr_token') : null;
  const isLearner = (() => {
    try {
      return (JSON.parse(sessionStorage.getItem('upskillr_user') || '{}')?.role || '').toLowerCase() === 'learner';
    } catch {
      return false;
    }
  })();

  const { data: enrolmentsData = [] } = useQuery({
    queryKey: ['learner', 'enrolments'],
    enabled: Boolean(token && isLearner),
    staleTime: 60 * 1000,
    queryFn: async () => {
      const response = await trackedFetch(`${API_BASE}/courses/learner/my-enrolments`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      return data.success && Array.isArray(data.enrolments) ? data.enrolments : [];
    }
  });

  const enrolledMap = useMemo(() => {
    const map = {};
    enrolmentsData.forEach((e) => {
      if (e.courseId && e.courseId._id) {
        map[e.courseId._id] = true;
      }
    });
    return map;
  }, [enrolmentsData]);

  const handleEnrol = async (courseId, courseTitle) => {
    const token = sessionStorage.getItem('upskillr_token');
    if (!token) {
      sessionStorage.setItem('upskillr_redirect_after_login', `/courses/${courseId}`);
      toast.warning('Please log in as a Learner to enrol in courses.');
      window.history.pushState({}, '', '/login');
      window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/login' } }));
      return;
    }

    try {
      const response = await fetch(`${API_BASE}/courses/enrol`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        credentials: 'include',
        body: JSON.stringify({ courseId })
      });
      const data = await response.json();
      if (response.ok && data.success) {
        toast.success(data.message || `Successfully enrolled in ${courseTitle}!`);
        queryClient.invalidateQueries({ queryKey: ['learner', 'enrolments'] });
        queryClient.invalidateQueries({ queryKey: ['learner', 'dashboardSummary'] });
        window.dispatchEvent(new Event('upskillr_points_updated'));
        const nextPath = '/learner/my-learning?tab=not_started';
        window.history.pushState({}, '', nextPath);
        window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: nextPath } }));
      } else {
        toast.error(data.message || 'Enrolment failed.');
      }
    } catch (err) {
      toast.error('Error during enrolment.');
    }
  };


  const formatLastUpdated = (dateString) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    if (isNaN(date.getTime())) return '';
    const options = { month: 'short', year: 'numeric' };
    return date.toLocaleDateString('en-US', options);
  };

  const getAvatarUrl = (avatar) => {
    if (!avatar) return null;
    if (avatar.startsWith('http')) return avatar;
    return `${BACKEND_URL}${avatar}`;
  };

  const filteredCourses = courses
    .filter((c) => {
      const matchesCategory =
        selectedCategory === 'all' ||
        (c.category || '').toLowerCase() === selectedCategory.toLowerCase();
      const matchesLevel =
        selectedLevel === 'all' ||
        (c.skillLevel || c.level || '').toLowerCase() === selectedLevel.toLowerCase();
      const courseStatus = (c.status || c.state || '').toLowerCase();
      const matchesStatus =
        selectedStatus === 'all' ||
        (selectedStatus === 'published' && courseStatus === 'published') ||
        (selectedStatus === 'completed' && courseStatus === 'completed');
      const priceVal = Number(c.price || 0);
      const matchesPrice =
        selectedPrice === 'all' ||
        (selectedPrice === 'free' && priceVal === 0) ||
        (selectedPrice === 'paid' && priceVal > 0);
      const q = debouncedSearch.trim().toLowerCase();
      const matchesSearch =
        !q ||
        (c.title || '').toLowerCase().includes(q) ||
        (c.description || '').toLowerCase().includes(q) ||
        (c.instructorName && c.instructorName.toLowerCase().includes(q));
      return matchesCategory && matchesLevel && matchesStatus && matchesPrice && matchesSearch;
    })
    .sort((a, b) => {
      if (sortBy === 'rating') return (Number(b.rating) || 0) - (Number(a.rating) || 0);
      if (sortBy === 'popular') return (Number(b.learnersCount) || 0) - (Number(a.learnersCount) || 0);
      if (sortBy === 'newest') return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      return 0;
    });

  const hasActiveFilters =
    selectedCategory !== 'all' ||
    selectedLevel !== 'all' ||
    selectedStatus !== 'all' ||
    selectedPrice !== 'all' ||
    searchQuery.trim() !== '' ||
    sortBy !== 'relevant';

  const clearAllFilters = () => {
    setSelectedCategory('all');
    setSelectedLevel('all');
    setSelectedStatus('all');
    setSelectedPrice('all');
    setSearchQuery('');
    setSortBy('relevant');
  };

  const categories = ['all', 'Web Development', 'Data Science', 'Design', 'Business', 'Marketing', 'Finance', 'Productivity', 'AI & ML', 'Photography'];

  return (
    <div className="explore-courses-page section">
      <div className="container">
        {/* Explore Hero Redesign */}
        <div className="explore-hero">
          <div className="explore-hero-content">
            <div className="badge-pill hero-badge">
              <Sparkles size={14} />
              <span>EXPLORE CATALOG</span>
            </div>
            <h1 className="explore-title">
              Explore <span className="text-highlight">Expert-Led</span> Courses
            </h1>
            <p className="explore-subtitle">
              Master real-world skills with courses created by expert instructors on UpSkillr.
            </p>
            <div className="explore-search-box">
              <Search size={20} className="explore-search-icon" />
              <input
                type="text"
                className="explore-search-input"
                placeholder="Search courses, skills, or topics..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="explore-hero-illustration">
            <div
              className="explore-illustration"
              dangerouslySetInnerHTML={{ __html: exploreCoursesSvg }}
            />
          </div>
        </div>

        {/* Filter Bar */}
        <div className="explore-toolbar-top">
          <div className="explore-toolbar-filters">
            <div className="toolbar-select-wrap">
              <Tag size={15} className="toolbar-select-icon" />
              <select
                aria-label="Filter by price"
                className="toolbar-select"
                value={selectedPrice}
                onChange={(e) => setSelectedPrice(e.target.value)}
              >
                <option value="all">All Prices</option>
                <option value="free">Free</option>
                <option value="paid">Paid</option>
              </select>
            </div>

            <div className="toolbar-select-wrap">
              <BarChart2 size={15} className="toolbar-select-icon" />
              <select
                aria-label="Filter by level"
                className="toolbar-select"
                value={selectedLevel}
                onChange={(e) => setSelectedLevel(e.target.value)}
              >
                <option value="all">All Levels</option>
                <option value="Beginner">Beginner</option>
                <option value="Intermediate">Intermediate</option>
                <option value="Advanced">Advanced</option>
              </select>
            </div>

            <div className="toolbar-select-wrap">
              <BookOpen size={15} className="toolbar-select-icon" />
              <select
                aria-label="Filter by course status"
                className="toolbar-select"
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
              >
                <option value="all">All Status</option>
                <option value="published">Ongoing </option>
                <option value="completed">Completed</option>
              </select>
            </div>

            <div className="toolbar-select-wrap">
              <ArrowUpDown size={15} className="toolbar-select-icon" />
              <select
                aria-label="Sort courses"
                className="toolbar-select"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="relevant">Most relevant</option>
                <option value="popular">Most popular</option>
                <option value="rating">Highest rated</option>
                <option value="newest">Newest</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                className="toolbar-clear-btn"
                onClick={clearAllFilters}
              >
                <X size={14} />
                <span>Clear</span>
              </button>
            )}
          </div>

          <span className="explore-results-count">
            Showing {filteredCourses.length} {filteredCourses.length === 1 ? 'course' : 'courses'}
          </span>
        </div>

        <div className="explore-toolbar-bottom">
          <div className="category-chips-scroll" ref={categoryScrollRef}>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip ${selectedCategory === cat ? 'active' : ''}`}
                onClick={() => setSelectedCategory(cat)}
              >
                {cat === 'all' ? 'All Courses' : cat}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="scroll-next-btn"
            aria-label="Scroll categories to the right"
            onClick={() => categoryScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' })}
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {/* Courses Cards Grid */}
        {loading ? (
          <CoursePageSkeleton />
        ) : filteredCourses.length === 0 ? (
          <div className="empty-courses-card" style={{ marginTop: '2rem' }}>
            <BookOpen size={32} />
            <h2>No Published Courses Found</h2>
            <p>Check back soon as instructors publish new courses on UpSkillr.</p>
          </div>
        ) : (
          <div className="explore-courses-grid">
            {filteredCourses.map((course) => (
              <CourseCard
                key={course._id}
                course={course}
                isBookmarked={!!bookmarksMap[course._id]}
                onBookmarkToggle={(courseId, courseTitle) => {
                  setBookmarksMap((prev) => {
                    const nextState = !prev[courseId];
                    toast.info(nextState ? `Bookmarked "${courseTitle}"` : `Removed bookmark for "${courseTitle}"`);
                    return { ...prev, [courseId]: nextState };
                  });
                }}
                onNavigate={handleNavigateToCourse}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
