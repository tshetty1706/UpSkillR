import { useState, useEffect, useCallback } from 'react';
import {
  Award,
  CheckCircle2,
  Lock,
  Play,
  RotateCcw,
  AlertCircle,
  Loader2,
  Eye
} from 'lucide-react';
import { API_BASE } from '../../../config/api';
import { navigateTo } from '../../../utils/navigationHelper';
import './CourseAssessmentsTab.css';

export const CourseAssessmentsTab = ({
  courseId,
  course,
  enrolment,
  user
}) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [assessments, setAssessments] = useState([]);

  const getAuthHeader = () => {
    const token = sessionStorage.getItem('upskillr_token') || localStorage.getItem('upskillr_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchAssessments = useCallback(async () => {
    if (!courseId) return;
    if (!enrolment || !user) {
      setAssessments(course?.courseAssessments || []);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/learner-assessments`, {
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load course assessments.');
      }
      setAssessments(data.assessments || []);
    } catch (err) {
      setError(err.message || 'Unable to load assessment details.');
    } finally {
      setLoading(false);
    }
  }, [courseId, enrolment, user, course?.courseAssessments]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        fetchAssessments();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [fetchAssessments]);

  if (loading) {
    return (
      <div className="assessments-tab-loading" role="status" aria-live="polite">
        <Loader2 size={24} className="assessments-spinner" />
        <span>Loading course assessments...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="assessments-tab-error">
        <AlertCircle size={32} />
        <h3>Unable to Load Assessments</h3>
        <p>{error}</p>
        <button type="button" className="btn btn-primary" onClick={fetchAssessments}>
          Try Again
        </button>
      </div>
    );
  }

  if (!enrolment) {
    return (
      <div className="assessments-tab-empty">
        <Award size={40} className="empty-state-icon" />
        <h3>Enroll to Access Course Assessments</h3>
        <p>
          Enroll in this course to unlock graded milestone assessments and compete on the course leaderboard.
        </p>
      </div>
    );
  }

  if (assessments.length === 0) {
    return (
      <div className="assessments-tab-empty">
        <Award size={40} className="empty-state-icon" />
        <h3>No Published Assessments Yet</h3>
        <p>
          Your instructor has not published any milestone assessments for this course yet. Lesson knowledge checks remain available inside curriculum modules.
        </p>
      </div>
    );
  }

  return (
    <div className="learner-assessments-list" role="list">
      {assessments.map((ass, idx) => {
        const isUnlocked = Boolean(ass.unlocked);
        const isAvailable = ass.availabilityStatus !== 'unavailable' && ass.state !== 'draft';
        const hasAttempted = Boolean(
          (ass.hasCompletedOfficial && ass.officialAttempt) || (ass.attemptsCount && ass.attemptsCount > 0)
        );
        const prereq = ass.prerequisiteInfo || {};
        const totalRequired = Number(prereq.totalRequiredModules) || 0;
        const completedRequired = Number(prereq.completedRequiredModules) || 0;

        const statusBadge = !isAvailable
          ? { className: 'status-unavailable', label: 'Unavailable', icon: <AlertCircle size={13} /> }
          : !isUnlocked
            ? { className: 'status-locked', label: 'Locked', icon: <Lock size={13} /> }
            : { className: 'status-published', label: 'Published', icon: <CheckCircle2 size={13} /> };

        const lockExplanation =
          prereq.lockMessage ||
          (totalRequired > 0
            ? `Complete all ${totalRequired} prerequisite modules (${completedRequired}/${totalRequired} completed) to unlock this assessment.`
            : 'Complete all prerequisite requirements to unlock this assessment.');

        const targetUrl = hasAttempted
          ? `/assessment/${courseId}/${ass._id}?mode=retake`
          : `/assessment/${courseId}/${ass._id}`;

        const handleOpenInstructions = () => {
          if (!isAvailable) return;
          navigateTo(targetUrl);
        };

        const handleCardKeyDown = (e) => {
          if (!isAvailable) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            navigateTo(targetUrl);
          }
        };

        return (
          <article
            key={ass._id || idx}
            className={`learner-assessment-card ${!isUnlocked ? 'is-locked' : ''} ${isAvailable ? 'is-clickable' : ''}`}
            role="listitem"
            tabIndex={isAvailable ? 0 : undefined}
            onClick={isAvailable ? handleOpenInstructions : undefined}
            onKeyDown={isAvailable ? handleCardKeyDown : undefined}
            aria-label={isAvailable ? `${ass.title} — ${statusBadge.label}. Open assessment instructions` : ass.title}
          >
            <div className="la-card-row">
              <div className="la-card-identity">
                <div className="la-index-badge" aria-hidden="true">
                  <Award size={18} />
                </div>
                <div className="la-title-group">
                  <div className="la-title-line">
                    <h3 className="la-title">{ass.title}</h3>
                    <span className={`la-status-badge ${statusBadge.className}`}>
                      {statusBadge.icon}
                      <span>{statusBadge.label}</span>
                    </span>
                  </div>

                  {!isUnlocked && (
                    <p className="la-lock-note" role="note">
                      <Lock size={14} aria-hidden="true" />
                      <span>{lockExplanation}</span>
                    </p>
                  )}
                </div>
              </div>

              <div className="la-card-action">
                {!isAvailable ? (
                  <button
                    type="button"
                    className="btn-la-primary is-locked"
                    disabled
                    aria-disabled="true"
                    title="This assessment is currently unavailable."
                  >
                    <Lock size={15} />
                    <span>Unavailable</span>
                  </button>
                ) : !isUnlocked ? (
                  <button
                    type="button"
                    className="btn-la-locked-view"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenInstructions();
                    }}
                    title="View assessment instructions and prerequisite progress"
                  >
                    <Eye size={15} />
                    <span>View Instructions</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-la-primary"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenInstructions();
                    }}
                  >
                    {hasAttempted ? <RotateCcw size={15} /> : <Play size={15} />}
                    <span>{hasAttempted ? 'Retake Assessment' : 'Take Assessment'}</span>
                  </button>
                )}
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
};

export default CourseAssessmentsTab;
