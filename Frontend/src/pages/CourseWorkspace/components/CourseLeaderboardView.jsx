import { useState, useEffect, useCallback } from 'react';
import {
  Trophy,
  Medal,
  Users,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Compass,
  Award
} from 'lucide-react';
import { Avatar } from '../../../components/common/Avatar/Avatar';
import { API_BASE } from '../../../config/api';
import './CourseLeaderboardView.css';

const formatScoreWithPercent = (earned, possible, percentage) => {
  const safeEarned = Number.isFinite(Number(earned)) ? Number(earned) : 0;
  const safePossible = Number.isFinite(Number(possible)) ? Number(possible) : 0;
  const safePct = percentage !== null && percentage !== undefined ? Number(percentage) : 0;
  return `${safeEarned}/${safePossible} (${safePct}%)`;
};

export const CourseLeaderboardView = ({ courseId, courseTitle }) => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);

  const loadLeaderboardRequest = useCallback(async (targetPage, isCancelled = () => false) => {
    if (!courseId) return;

    const token = sessionStorage.getItem('upskillr_token');
    const authHeaders = {};
    if (token) authHeaders['Authorization'] = `Bearer ${token}`;

    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/course-leaderboard?page=${targetPage}&limit=10`, {
        headers: authHeaders,
        credentials: 'include'
      });
      const result = await res.json();
      if (isCancelled()) return;

      if (res.ok && result.success) {
        setData(result);
        setError(null);
      } else {
        setError(result.message || 'Failed to load course leaderboard.');
      }
    } catch (err) {
      if (isCancelled()) return;
      console.error('Error fetching course leaderboard:', err);
      setError('Unable to connect to leaderboard service. Please check your network.');
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  }, [courseId]);

  const handleManualRetry = useCallback(() => {
    setLoading(true);
    setError(null);
    loadLeaderboardRequest(page);
  }, [loadLeaderboardRequest, page]);

  useEffect(() => {
    let cancelled = false;
    const timerId = setTimeout(() => {
      if (!cancelled) {
        setLoading(true);
        setError(null);
        loadLeaderboardRequest(page, () => cancelled);
      }
    }, 0);

    return () => {
      cancelled = true;
      clearTimeout(timerId);
    };
  }, [loadLeaderboardRequest, page]);

  // Refresh leaderboard dynamically whenever a learner completes a quiz or assessment
  useEffect(() => {
    let cancelled = false;
    const handleRefresh = () => {
      if (!cancelled) {
        loadLeaderboardRequest(page, () => cancelled);
      }
    };
    window.addEventListener('upskillr_points_updated', handleRefresh);
    window.addEventListener('upskillr_leaderboard_updated', handleRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('upskillr_points_updated', handleRefresh);
      window.removeEventListener('upskillr_leaderboard_updated', handleRefresh);
    };
  }, [loadLeaderboardRequest, page]);

  const renderRankBadge = (rank) => {
    if (rank === 1) {
      return (
        <span className="course-rank-badge rank-gold" title="1st Place (Gold)">
          <Trophy size={16} className="rank-badge-icon" />
          <span>1</span>
        </span>
      );
    }
    if (rank === 2) {
      return (
        <span className="course-rank-badge rank-silver" title="2nd Place (Silver)">
          <Medal size={16} className="rank-badge-icon" />
          <span>2</span>
        </span>
      );
    }
    if (rank === 3) {
      return (
        <span className="course-rank-badge rank-bronze" title="3rd Place (Bronze)">
          <Medal size={16} className="rank-badge-icon" />
          <span>3</span>
        </span>
      );
    }
    return (
      <span className="course-rank-badge rank-standard">
        <span>{rank}</span>
      </span>
    );
  };

  if (loading) {
    return (
      <div className="course-leaderboard-pane-container">
        <div className="course-leaderboard-loading-box">
          <div className="loading-orbit-spinner" />
          <p>Calculating official course standings...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="course-leaderboard-pane-container">
        <div className="course-leaderboard-error-card">
          <AlertCircle size={38} className="error-icon" />
          <h3>Leaderboard Unavailable</h3>
          <p>{error}</p>
          <button
            type="button"
            className="btn-retry-leaderboard"
            onClick={handleManualRetry}
          >
            <RefreshCw size={15} />
            <span>Try Again</span>
          </button>
        </div>
      </div>
    );
  }

  const {
    courseTitle: titleFromApi,
    totalLearners = 0,
    totalEligibleParticipants = totalLearners,
    methodology,
    pagination = {
      currentPage: page,
      limit: 10,
      totalLearners: totalEligibleParticipants,
      totalPages: 1,
      hasPrevPage: false,
      hasNextPage: false
    },
    leaderboard = [],
    currentUserRank
  } = data || {};

  const displayTitle = titleFromApi || courseTitle || 'Course';
  const eligibleCount = totalEligibleParticipants ?? pagination.totalLearners ?? leaderboard.length;
  const startRow = pagination.totalLearners > 0
    ? (pagination.currentPage - 1) * pagination.limit + 1
    : 0;
  const endRow = Math.min(pagination.currentPage * pagination.limit, pagination.totalLearners);

  return (
    <div className="course-leaderboard-pane-container">
      {/* ─── 1. TOP HEADER & METADATA ─── */}
      <header className="course-leaderboard-header">
        <div className="leaderboard-heading-row">
          <div className="leaderboard-title-group">
            <div className="leaderboard-icon-wrapper">
              <Trophy size={24} className="leaderboard-trophy-icon" />
            </div>
            <div>
              <div className="leaderboard-breadcrumb-crumb">{displayTitle}</div>
              <h1 className="course-leaderboard-title">Course Leaderboard</h1>
            </div>
          </div>

          <div className="leaderboard-header-meta-chips">
            <span className="leaderboard-meta-chip enrolled-chip" title="Ranked Eligible Participants">
              <Users size={14} />
              <span>
                {eligibleCount} {eligibleCount === 1 ? 'Participant' : 'Participants'}
              </span>
            </span>
          </div>
        </div>

        {/* ─── 3. CURRENT LEARNER STANDING SECTION ─── */}
        {currentUserRank ? (
          <div className="current-user-standing-banner">
            <div className="user-standing-left">
              <div className="standing-rank-display">
                <span className="standing-rank-label">Your Rank</span>
                <div className="standing-rank-value">
                  {renderRankBadge(currentUserRank.rank)}
                  <span className="rank-number-text">
                    Rank #{currentUserRank.rank} of {currentUserRank.totalEligibleParticipants || eligibleCount}
                  </span>
                </div>
              </div>

              {currentUserRank.page && currentUserRank.page !== pagination.currentPage && (
                <button
                  type="button"
                  className="btn-jump-my-rank"
                  onClick={() => setPage(currentUserRank.page)}
                >
                  <Compass size={14} />
                  <span>Go to Page {currentUserRank.page}</span>
                </button>
              )}
            </div>

            <div className="user-standing-metrics-grid">
              <div className="standing-metric-cell">
                <span className="metric-cell-label">Overall Score</span>
                <span className="metric-cell-val text-brand font-mono">
                  {formatScoreWithPercent(
                    currentUserRank.overallEarnedMarks,
                    currentUserRank.overallPossibleMarks,
                    currentUserRank.overallPerformance
                  )}
                </span>
              </div>

              <div className="standing-metric-cell">
                <span className="metric-cell-label">Quiz Score</span>
                <span className={`metric-cell-val font-mono ${currentUserRank.hasAttemptedQuiz ? '' : 'text-muted'}`}>
                  {currentUserRank.hasAttemptedQuiz
                    ? formatScoreWithPercent(
                        currentUserRank.quizMarks,
                        currentUserRank.quizTotalPossibleMarks,
                        currentUserRank.quizPercentage
                      )
                    : 'Not attempted'}
                </span>
              </div>

              <div className="standing-metric-cell">
                <span className="metric-cell-label">Assessment Score</span>
                <span className={`metric-cell-val font-mono ${currentUserRank.hasAttemptedAssessment ? '' : 'text-muted'}`}>
                  {currentUserRank.hasAttemptedAssessment
                    ? formatScoreWithPercent(
                        currentUserRank.assessmentMarks,
                        currentUserRank.assessmentTotalPossibleMarks,
                        currentUserRank.assessmentPercentage
                      )
                    : 'Not attempted'}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="current-user-ineligible-banner" role="status">
            <div className="ineligible-banner-icon">
              <Award size={20} />
            </div>
            <div className="ineligible-banner-copy">
              <strong>Give a quiz or assessment to appear on the leaderboard!</strong>
              <span>Submit your first official quiz or course assessment attempt to earn an official rank.</span>
            </div>
          </div>
        )}
      </header>

      {/* ─── 4. LEADERBOARD TABLE / EMPTY STATE ─── */}
      <section className="course-leaderboard-table-section" aria-label="Course Ranking Table">
        {leaderboard.length === 0 ? (
          <div className="course-leaderboard-empty-state">
            <div className="empty-trophy-wrapper">
              <Trophy size={48} className="empty-trophy-icon" />
            </div>
            <h3>Be the first to earn a rank on this leaderboard!</h3>
            <p>
              Complete any quiz or assessment in this course to claim the #1 spot and set the pace for your peers.
            </p>
          </div>
        ) : (
          <div className="leaderboard-table-responsive-wrapper">
            <table className="course-leaderboard-table">
              <thead>
                <tr>
                  <th className="col-rank">Rank</th>
                  <th className="col-student">Learner</th>
                  <th className="col-quiz-marks text-right">Quiz Score</th>
                  <th className="col-assessment-marks text-right">Assessment Score</th>
                  <th className="col-overall-score text-right">Overall Score</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((student) => {
                  const isCurrent = student.isCurrentUser;
                  const quizDisplay = student.hasAttemptedQuiz
                    ? formatScoreWithPercent(
                        student.quizMarks,
                        student.quizTotalPossibleMarks,
                        student.quizPercentage
                      )
                    : null;
                  const assessmentDisplay = student.hasAttemptedAssessment
                    ? formatScoreWithPercent(
                        student.assessmentMarks,
                        student.assessmentTotalPossibleMarks,
                        student.assessmentPercentage
                      )
                    : null;

                  return (
                    <tr
                      key={student.learnerId}
                      className={`leaderboard-student-row ${isCurrent ? 'current-student-row' : ''}`}
                    >
                      {/* Rank */}
                      <td className="col-rank" data-label="Rank">
                        <div className="rank-cell-content">
                          {renderRankBadge(student.rank)}
                        </div>
                      </td>

                      {/* Learner */}
                      <td className="col-student" data-label="Learner">
                        <div className="student-profile-cell">
                          <Avatar
                            image={student.avatar}
                            name={student.displayName}
                            size="small"
                            className="leaderboard-student-avatar"
                          />
                          <div className="student-name-stack">
                            <span className="student-display-name">
                              {student.displayName}
                            </span>
                            {isCurrent && (
                              <span className="you-badge-chip">You</span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Quiz Score */}
                      <td className="col-quiz-marks text-right font-mono" data-label="Quiz Score">
                        {quizDisplay ? (
                          <span className="score-pill-plain">{quizDisplay}</span>
                        ) : (
                          <span className="status-not-attempted">Not attempted</span>
                        )}
                      </td>

                      {/* Assessment Score */}
                      <td className="col-assessment-marks text-right font-mono" data-label="Assessment Score">
                        {assessmentDisplay ? (
                          <span className="score-pill-plain">{assessmentDisplay}</span>
                        ) : (
                          <span className="status-not-attempted">Not attempted</span>
                        )}
                      </td>

                      {/* Overall Combined Score */}
                      <td className="col-overall-score text-right font-mono" data-label="Overall Score">
                        <span className="overall-score-pill">
                          {formatScoreWithPercent(
                            student.overallEarnedMarks,
                            student.overallPossibleMarks,
                            student.overallPerformance
                          )}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ─── 5. SERVER-SIDE PAGINATION CONTROLS ─── */}
      {pagination.totalLearners > 0 && (
        <div className="leaderboard-pagination-bar">
          <div className="lb-pagination-summary">
            Showing <strong>{startRow}–{endRow}</strong> of <strong>{pagination.totalLearners}</strong> ranked {pagination.totalLearners === 1 ? 'learner' : 'learners'}
          </div>

          <div className="lb-pagination-controls">
            <button
              type="button"
              className="btn-lb-page"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={!pagination.hasPrevPage || loading}
            >
              <ChevronLeft size={16} />
              <span>Previous</span>
            </button>

            <span className="lb-page-indicator">
              Page <strong>{pagination.currentPage}</strong> of <strong>{pagination.totalPages}</strong>
            </span>

            <button
              type="button"
              className="btn-lb-page"
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              disabled={!pagination.hasNextPage || loading}
            >
              <span>Next</span>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      <footer className="course-leaderboard-footer">
        <p className="footer-rules-note">
          {methodology ||
            'Course rankings are determined by combined percentage performance across official first attempts of attempted quizzes and assessments: (Quiz Marks + Assessment Marks) / (Attempted Quiz Max Marks + Attempted Assessment Max Marks) × 100. Practice retakes never overwrite official scores or add duplicate attempts.'}
        </p>
      </footer>
    </div>
  );
};

export default CourseLeaderboardView;
