import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { CheckCircle2, ChevronRight } from 'lucide-react';
import { CourseCard } from '../../common/CourseCard/CourseCard';
import { useToast } from '../../../context/ToastContext';
import { API_BASE } from '../../../config/api';
import './LearnerExploreView.css';

export const LearnerExploreView = ({
  enrolments = [],
  onEnrolCourse,
  onNavigateToCourse
}) => {
  const { toast } = useToast();
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedLevel, setSelectedLevel] = useState('All');
  const [enrollingId, setEnrollingId] = useState(null);
  const [bookmarksMap, setBookmarksMap] = useState({});
  const categoryScrollRef = useRef(null);

  // Set of enrolled course IDs to strictly exclude
  const enrolledIds = useMemo(() => {
    return new Set(
      enrolments.map((e) => {
        const id = typeof e.courseId === 'object' ? e.courseId?._id : e.courseId;
        return String(id);
      })
    );
  }, [enrolments]);

  const fetchCourses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/courses/published`);
      const data = await res.json();
      if (data.success && Array.isArray(data.courses)) {
        setCourses(data.courses);
      }
    } catch (err) {
      console.error('Failed to load published courses:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCourses();
  }, [fetchCourses]);

  // Extract unique categories from published courses
  const categories = useMemo(() => {
    const set = new Set(['All']);
    courses.forEach((c) => {
      if (c.category && c.category.trim()) set.add(c.category.trim());
    });
    return Array.from(set);
  }, [courses]);

  // Filter available courses: strictly EXCLUDE already enrolled courses
  const availableCourses = useMemo(() => {
    return courses.filter((c) => {
      // 1. Exclude if already enrolled
      if (enrolledIds.has(String(c._id))) return false;

      // 2. Filter by category
      if (selectedCategory !== 'All' && c.category !== selectedCategory) return false;

      // 3. Filter by skill level
      if (selectedLevel !== 'All' && c.skillLevel !== selectedLevel) return false;

      return true;
    });
  }, [courses, enrolledIds, selectedCategory, selectedLevel]);

  const handleEnrollClick = async (course) => {
    setEnrollingId(course._id);
    try {
      if (onEnrolCourse) {
        await onEnrolCourse(course._id);
      }
    } finally {
      setEnrollingId(null);
    }
  };

  return (
    <div className="learner-explore-page">
      <div className="explore-header-row">
        <div>
          <h1 className="explore-page-title">Explore Courses</h1>
          <p className="explore-page-subtitle">
            Discover new skills and courses available for enrollment.
          </p>
        </div>

        {/* Skill Level Dropdown Filter */}
        <div className="explore-filters-row">
          <div className="filter-select-wrap">
            <label htmlFor="explore-level-select" className="filter-label">Skill Level</label>
            <select
              id="explore-level-select"
              className="filter-select"
              value={selectedLevel}
              onChange={(e) => setSelectedLevel(e.target.value)}
            >
              <option value="All">All Levels</option>
              <option value="Beginner">Beginner</option>
              <option value="Intermediate">Intermediate</option>
              <option value="Advanced">Advanced</option>
            </select>
          </div>
        </div>
      </div>

      {/* Category Filter Pills (matches Public Explore bar) */}
      <div className="learner-explore-toolbar-bottom" role="region" aria-label="Course categories">
        <div className="learner-category-chips-scroll" ref={categoryScrollRef}>
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              className={`learner-chip ${selectedCategory === cat ? 'active' : ''}`}
              onClick={() => setSelectedCategory(cat)}
            >
              {cat === 'All' ? 'All Courses' : cat}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="learner-scroll-next-btn"
          aria-label="Scroll categories to the right"
          onClick={() => categoryScrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' })}
        >
          <ChevronRight size={18} />
        </button>
      </div>

      {loading ? (
        <div className="explore-loading">Loading available courses...</div>
      ) : availableCourses.length === 0 ? (
        <div className="explore-empty-card">
          <div className="explore-empty-icon" aria-hidden="true">
            <CheckCircle2 size={32} />
          </div>
          <h2 className="empty-title">
            {courses.length > 0 && enrolledIds.size >= courses.length
              ? "You're Enrolled in All Available Courses!"
              : "No Available Courses Found"}
          </h2>
          <p className="empty-desc">
            {courses.length > 0 && enrolledIds.size >= courses.length
              ? "Great job! You have enrolled in every available course. Head over to My Learning to continue your coursework."
              : "Try adjusting your category or skill level filters to explore other courses."}
          </p>
          {selectedCategory !== 'All' || selectedLevel !== 'All' ? (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setSelectedCategory('All');
                setSelectedLevel('All');
              }}
              style={{ minHeight: '44px', padding: '8px 20px' }}
            >
              Reset Filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="learner-explore-courses-grid">
          {availableCourses.map((course) => {
            const isEnrolling = enrollingId === course._id;

            return (
              <CourseCard
                key={course._id}
                course={course}
                showCertificateBadge={false}
                statsVariant="learner"
                isBookmarked={!!bookmarksMap[course._id]}
                onBookmarkToggle={(courseId, courseTitle) => {
                  setBookmarksMap((prev) => {
                    const nextState = !prev[courseId];
                    toast.info(nextState ? `Bookmarked "${courseTitle}"` : `Removed bookmark for "${courseTitle}"`);
                    return { ...prev, [courseId]: nextState };
                  });
                }}
                onNavigate={(courseId) => onNavigateToCourse && onNavigateToCourse(courseId)}
                renderActions={(targetCourse) => (
                  <>
                    <button
                      type="button"
                      className="btn course-view-btn course-view-btn--secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        onNavigateToCourse && onNavigateToCourse(targetCourse._id);
                      }}
                      aria-label={`View course overview for ${targetCourse.title}`}
                    >
                      <span>View Details</span>
                    </button>

                    <button
                      type="button"
                      className="btn btn-primary course-view-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleEnrollClick(targetCourse);
                      }}
                      disabled={isEnrolling}
                      aria-label={`Enroll in ${targetCourse.title}`}
                    >
                      <span>{isEnrolling ? 'Enrolling...' : 'Enroll Now'}</span>
                    </button>
                  </>
                )}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};

export default LearnerExploreView;

