import React, { useState, useEffect, useRef } from 'react';
import { API_BASE } from '../../../config/api';

const EXPLORE_CACHE_TTL_MS = 60 * 1000;
let exploreCoursesCache = { courses: null, timestamp: 0 };
import {
  BookOpen, Search, Sparkles, SlidersHorizontal, BarChart2, ChevronRight, ChevronDown, ChevronUp, X
} from 'lucide-react';
import './ExploreCourses.css';
import { useToast } from '../../../context/ToastContext';
import exploreCoursesSvg from '../../../assets/illustrations/explore_courses.svg?raw';
import { CourseCard } from '../../common/CourseCard/CourseCard';
import { recordCourseReturnUrl } from '../../../utils/navigationHelper';

export const ExploreCourses = () => {
  const { toast } = useToast();
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [selectedLevel, setSelectedLevel] = useState('all');
  const [selectedStatus, setSelectedStatus] = useState('all');
  const [selectedPrice, setSelectedPrice] = useState('all');
  const [sortBy, setSortBy] = useState('relevant');
  const [showFiltersPanel, setShowFiltersPanel] = useState(false);
  const [enrolledMap, setEnrolledMap] = useState({});
  const [bookmarksMap, setBookmarksMap] = useState({});
  const categoryScrollRef = useRef(null);

  const handleNavigateToCourse = (courseId) => {
    recordCourseReturnUrl(window.location.pathname + window.location.search);
    const path = `/courses/${courseId}`;
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
  };

  useEffect(() => {
    fetchPublishedCourses();
    fetchLearnerEnrolments();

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

  const fetchPublishedCourses = async () => {
    setLoading(true);
    try {
      const response = await fetch('http://localhost:5000/api/courses/published');
      const data = await response.json();
      if (data.success) {
        setCourses(data.courses || []);
      }
    } catch (err) {
      console.error('Failed to fetch courses', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchLearnerEnrolments = async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      if (!token) return;
      const response = await fetch('http://localhost:5000/api/courses/learner/my-enrolments', {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      if (data.success && data.enrolments) {
        const map = {};
        data.enrolments.forEach((e) => {
          if (e.courseId && e.courseId._id) {
            map[e.courseId._id] = true;
          }
        });
        setEnrolledMap(map);
      }
    } catch (err) {
      console.error('Failed to fetch enrolments', err);
    }
  };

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
      const response = await fetch('http://localhost:5000/api/courses/enrol', {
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
        setEnrolledMap((prev) => ({ ...prev, [courseId]: true }));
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
    return `http://localhost:5000${avatar}`;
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
      const q = searchQuery.trim().toLowerCase();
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
            <button
              type="button"
              className={`btn btn-outline toolbar-btn ${showFiltersPanel ? 'active' : ''}`}
              onClick={() => setShowFiltersPanel((prev) => !prev)}
              aria-expanded={showFiltersPanel}
            >
              <SlidersHorizontal size={14} />
              <span>Filter</span>
              {showFiltersPanel ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            <div className="toolbar-select-wrap">
              <BarChart2 size={14} className="toolbar-select-icon" />
              <select
                aria-label="Filter by level"
                className="btn btn-outline toolbar-btn toolbar-select"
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
              <BookOpen size={14} className="toolbar-select-icon" />
              <select
                aria-label="Filter by course status"
                className="btn btn-outline toolbar-btn toolbar-select"
                value={selectedStatus}
                onChange={(e) => setSelectedStatus(e.target.value)}
              >
                <option value="all">All Status</option>
                <option value="published">Ongoing (Published)</option>
                <option value="completed">Completed</option>
              </select>
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-outline toolbar-btn"
                onClick={clearAllFilters}
              >
                <X size={14} />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="explore-toolbar-sort">
            <select
              aria-label="Sort courses"
              className="btn btn-outline toolbar-btn toolbar-select"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="relevant">Most relevant</option>
              <option value="popular">Most popular</option>
              <option value="rating">Highest rated</option>
              <option value="newest">Newest</option>
            </select>
          </div>
        </div>

        {showFiltersPanel && (
          <div className="explore-toolbar-top" style={{ marginTop: '-8px', paddingTop: '8px', gap: '10px', flexWrap: 'wrap' }}>
            <div className="explore-toolbar-filters">
              <span style={{ fontSize: '0.85rem', opacity: 0.75, marginRight: '4px' }}>Price:</span>
              {['all', 'free', 'paid'].map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`chip ${selectedPrice === p ? 'active' : ''}`}
                  onClick={() => setSelectedPrice(p)}
                >
                  {p === 'all' ? 'All' : p === 'free' ? 'Free' : 'Paid'}
                </button>
              ))}
            </div>
            <span style={{ fontSize: '0.85rem', opacity: 0.75 }}>
              Showing {filteredCourses.length} {filteredCourses.length === 1 ? 'course' : 'courses'}
            </span>
          </div>
        )}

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
          <div className="loading-workspace-spinner">Loading courses...</div>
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
