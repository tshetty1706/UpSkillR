import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookOpen, AlertCircle, RefreshCw, ChevronRight } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { CourseOverviewTemplate } from '../../components/instructor/courses/courseCreation/OverviewTemplate/CourseOverviewTemplate';
import { API_BASE } from '../../config/api';
import { trackedFetch, getAuthHeaders } from '../../lib/queryClient';
import { ColdStartNotice } from '../../components/common/Skeleton/SkeletonLoaders';
import './CourseOverviewPage.css';

export const CourseOverviewPage = ({ courseId, user = null }) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [enrolling, setEnrolling] = useState(false);

  const token = typeof window !== 'undefined' ? sessionStorage.getItem('upskillr_token') : null;
  const storedUserRole = (() => {
    try {
      return (JSON.parse(sessionStorage.getItem('upskillr_user') || '{}')?.role || '').toLowerCase();
    } catch {
      return '';
    }
  })();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [courseId]);

  const {
    data,
    isLoading: loading,
    error: queryError,
    refetch: fetchCourseOverview
  } = useQuery({
    queryKey: ['course', 'publicOverview', String(courseId)],
    enabled: Boolean(courseId),
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await trackedFetch(`${API_BASE}/courses/public/${courseId}/overview`, {
        headers: getAuthHeaders()
      });
      const json = await res.json();
      if (!json.success) {
        throw new Error(json.message || 'Course not found or unavailable.');
      }
      return json;
    }
  });

  const error = queryError ? (queryError.message || 'Unable to load course overview. Please check your connection.') : null;

  const { data: learnerEnrolments } = useQuery({
    queryKey: ['learner', 'enrolments'],
    enabled: Boolean(courseId && token && storedUserRole === 'learner'),
    staleTime: 60 * 1000,
    queryFn: async () => {
      const res = await trackedFetch(`${API_BASE}/courses/learner/my-enrolments`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      return json.success && Array.isArray(json.enrolments) ? json.enrolments : [];
    }
  });

  const isEnrolled = Boolean(
    Array.isArray(learnerEnrolments) &&
    learnerEnrolments.some((e) => {
      const id = typeof e.courseId === 'object' ? e.courseId?._id : e.courseId;
      return String(id) === String(courseId);
    })
  );

  const handleBack = () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.history.pushState({}, '', '/courses');
      window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/courses' } }));
    }
  };

  const handleNavigateCourses = () => {
    window.history.pushState({}, '', '/courses');
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/courses' } }));
  };

  const handleGoToLearning = () => {
    window.history.pushState({}, '', '/learner');
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/learner' } }));
  };

  const handleEnroll = async () => {
    const token = sessionStorage.getItem('upskillr_token');
    if (!token) {
      toast.warning('Please log in as a Learner to enroll in this course.');
      sessionStorage.setItem('upskillr_redirect_after_login', `/courses/${courseId}`);
      window.history.pushState({}, '', '/login');
      window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/login' } }));
      return;
    }

    setEnrolling(true);
    try {
      const res = await fetch(`${API_BASE}/courses/enrol`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ courseId })
      });
      const json = await res.json();
      if (json.success) {
        queryClient.invalidateQueries({ queryKey: ['learner', 'enrolments'] });
        queryClient.invalidateQueries({ queryKey: ['learner', 'dashboardSummary'] });
        toast.success(json.message || `Successfully enrolled in ${data?.course?.title || 'course'}!`);
      } else {
        toast.error(json.message || 'Enrollment failed.');
      }
    } catch (err) {
      toast.error('Error during enrollment. Please try again.');
    } finally {
      setEnrolling(false);
    }
  };

  const handleAskQuestion = async (questionText) => {
    const token = sessionStorage.getItem('upskillr_token');
    if (!token) {
      toast.warning('Please log in as a learner to ask a doubt.');
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/questions`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ question: questionText })
      });
      const json = await res.json();
      if (json.success) {
        toast.success('Your doubt has been submitted to the instructor!');
        fetchCourseOverview();
      } else {
        toast.error(json.message || 'Failed to submit question.');
      }
    } catch (err) {
      toast.error('Error submitting question. Please try again.');
    }
  };

  return (
    <div className="course-overview-page-wrapper">
      {/* Top Navigation / Breadcrumbs Bar */}
      <nav className="course-overview-top-nav" aria-label="Course Overview Navigation">
        <div className="course-overview-nav-container">
          <button
            type="button"
            className="overview-back-btn"
            onClick={handleBack}
            aria-label="Go back to previous page"
          >
            <ArrowLeft size={18} />
            <span>Back</span>
          </button>

          <div className="overview-breadcrumbs">
            <button
              type="button"
              className="breadcrumb-link"
              onClick={handleNavigateCourses}
            >
              Courses
            </button>
            <ChevronRight size={14} className="breadcrumb-separator" />
            {data?.course?.category && (
              <>
                <span className="breadcrumb-item breadcrumb-category">
                  {data.course.category}
                </span>
                <ChevronRight size={14} className="breadcrumb-separator" />
              </>
            )}
            <span className="breadcrumb-item breadcrumb-current" title={data?.course?.title}>
              {loading ? 'Loading course...' : data?.course?.title || 'Course Details'}
            </span>
          </div>
        </div>
      </nav>

      {/* Loading Skeleton State */}
      {loading && (
        <div className="course-overview-loading-state">
          <ColdStartNotice inline />
          <div className="overview-loading-hero-skeleton">
            <div className="container-loading">
              <div className="skeleton-pill" />
              <div className="skeleton-title" />
              <div className="skeleton-desc" />
              <div className="skeleton-meta" />
            </div>
          </div>
          <div className="overview-loading-body-skeleton">
            <div className="skeleton-main-content">
              <div className="skeleton-box" style={{ height: '140px' }} />
              <div className="skeleton-box" style={{ height: '220px' }} />
              <div className="skeleton-box" style={{ height: '180px' }} />
            </div>
            <div className="skeleton-sidebar-content">
              <div className="skeleton-card" style={{ height: '380px' }} />
            </div>
          </div>
        </div>
      )}

      {/* Error / Not Found State */}
      {!loading && error && (
        <div className="course-overview-error-state section">
          <div className="container error-container-box">
            <div className="error-icon-wrap">
              <AlertCircle size={44} />
            </div>
            <h2>Course Not Found</h2>
            <p>{error}</p>
            <div className="error-actions-row">
              <button
                type="button"
                className="btn btn-outline"
                onClick={fetchCourseOverview}
              >
                <RefreshCw size={16} />
                <span>Retry</span>
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleNavigateCourses}
              >
                <BookOpen size={16} />
                <span>Explore All Courses</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Page Course Overview Content */}
      {!loading && !error && data && (
        <CourseOverviewTemplate
          course={data.course}
          overview={data.overview}
          instructor={data.instructor}
          stats={data.stats}
          reviews={data.reviews}
          questions={data.questions}
          onAskQuestion={handleAskQuestion}
          onEnroll={handleEnroll}
          onGoToLearning={handleGoToLearning}
          isEnrolled={isEnrolled}
          enrolling={enrolling}
          isPreviewMode={false}
          user={user}
        />
      )}
    </div>
  );
};

export default CourseOverviewPage;
