import React, { useState } from 'react';
import { API_BASE } from '../../../config/api';
import {
  FileText,
  Award,
  Clock,
  CheckCircle2,
  AlertTriangle,
  PlayCircle,
  RotateCcw,
  BarChart3,
  HelpCircle,
  Bookmark
} from 'lucide-react';

export const QuizInfoView = ({
  quiz,
  hasAttempted,
  attemptsCount,
  firstAttempt,
  onStartQuiz,
  onViewAttempts,
  onViewLeaderboard,
  isStarting = false,
  isBookmarked = false,
  onToggleBookmark
}) => {
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueDesc, setIssueDesc] = useState('');
  const [issueSubmitting, setIssueSubmitting] = useState(false);
  const [issueFeedback, setIssueFeedback] = useState({ type: '', message: '' });

  const handleReportIssueSubmit = async (e) => {
    e.preventDefault();
    if (!issueDesc.trim()) return;
    const courseId = quiz?.courseId || window.location.pathname.match(/\/(?:courses?(?:\/workspace)?|learn)\/([^/?#]+)/)?.[1];
    if (!courseId) {
      setIssueFeedback({ type: 'error', message: 'Unable to identify course for this issue.' });
      return;
    }
    setIssueSubmitting(true);
    setIssueFeedback({ type: '', message: '' });
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/issues`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        credentials: 'include',
        body: JSON.stringify({
          courseId,
          itemType: 'quiz',
          itemId: quiz?._id || quiz?.id || '',
          itemTitle: quiz?.title || 'Quiz',
          description: issueDesc.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setIssueFeedback({ type: 'error', message: data.message || 'Failed to submit issue.' });
        return;
      }
      setIssueDesc('');
      setIssueFeedback({ type: 'success', message: 'Issue reported to your instructor.' });
      setTimeout(() => {
        setShowIssueModal(false);
        setIssueFeedback({ type: '', message: '' });
      }, 1200);
    } catch (err) {
      setIssueFeedback({ type: 'error', message: 'Network error while submitting issue.' });
    } finally {
      setIssueSubmitting(false);
    }
  };
  const durationMins = quiz?.durationMinutes || 10;
  const totalQuestions = quiz?.totalQuestions || 0;
  const totalMarks = quiz?.totalMarks || totalQuestions;
  const isCalculated = Boolean(quiz?.isCalculatedDuration);

  // Format seconds to mm:ss or mm minutes
  const formatTime = (secs) => {
    if (!secs) return '0 min';
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    if (m > 0 && s > 0) return `${m}m ${s}s`;
    if (m > 0) return `${m} min`;
    return `${s} sec`;
  };

  const handleViewAttempts = onViewAttempts || onViewLeaderboard;

  return (
    <div className="gfg-quiz-info-layout">
      {/* ─── Top Action Banner (Status & CTA) ─── */}
      <div className={`gfg-attempt-action-bar ${hasAttempted ? 'attempted' : ''}`}>
        <div className="gfg-action-text">
          {hasAttempted ? (
            <span>You have attempted this quiz ({attemptsCount} attempt{attemptsCount > 1 ? 's' : ''}).</span>
          ) : (
            <span>Ready to test your knowledge? Click below to begin your attempt.</span>
          )}
        </div>

        <div className="gfg-action-btn-group">
          {onToggleBookmark && (
            <button
              type="button"
              className={`btn-gfg-secondary ${isBookmarked ? 'is-bookmarked' : ''}`}
              onClick={() => onToggleBookmark()}
              title={isBookmarked ? 'Remove Quiz from Library' : 'Bookmark Quiz'}
              aria-label={isBookmarked ? 'Bookmarked Quiz' : 'Bookmark Quiz'}
            >
              <Bookmark size={18} fill={isBookmarked ? 'currentColor' : 'none'} />
              <span>{isBookmarked ? 'Bookmarked' : 'Bookmark'}</span>
            </button>
          )}

          {hasAttempted && handleViewAttempts && (
            <button
              type="button"
              className="btn-gfg-secondary"
              onClick={handleViewAttempts}
            >
              <BarChart3 size={18} />
              View My Attempts & Results
            </button>
          )}

          <button
            type="button"
            className="btn-gfg-primary"
            onClick={onStartQuiz}
            disabled={isStarting}
          >
            {hasAttempted ? (
              <>
                <RotateCcw size={18} />
                {isStarting ? 'Starting...' : 'Retake Quiz (Practice)'}
              </>
            ) : (
              <>
                <PlayCircle size={18} />
                {isStarting ? 'Starting...' : 'Start Quiz'}
              </>
            )}
          </button>
        </div>
      </div>

      {/* ─── Main Quiz Information Card (GFG-Inspired) ─── */}
      <div className="gfg-quiz-card">
        {/* Header Section */}
        <div className="gfg-quiz-header">
          <div className="gfg-title-row">
            <h1 className="gfg-quiz-title">{quiz?.title || 'Course Quiz'}</h1>
            <span className="gfg-badge-live">
              <span className="gfg-pulse-dot"></span>
              Available
            </span>
          </div>

          {/* Meta strip with icon pills */}
          <div className="gfg-meta-strip">
            <div className="gfg-meta-item">
              <FileText size={16} />
              <span>{totalQuestions} Questions</span>
            </div>

            <div className="gfg-meta-divider"></div>

            <div className="gfg-meta-item">
              <Award size={16} />
              <span>{totalMarks} Marks</span>
            </div>

            <div className="gfg-meta-divider"></div>

            <div className="gfg-meta-item">
              <Clock size={16} />
              <span>
                {durationMins} Minutes
                {isCalculated && <span className="gfg-calc-label">(Estimated)</span>}
              </span>
            </div>
          </div>

          {/* Description */}
          <p className="gfg-quiz-desc-text">
            {quiz?.description && quiz.description.trim() ? (
              quiz.description
            ) : (
              `Get Ready to test your skills with the ${quiz?.title || 'Quiz'}! Putting learners under a focused ${durationMins}-minute duration, this quiz will put your understanding to the test. Packed with a carefully curated selection of questions, completing this quiz will provide you with the confidence to master the concepts. We recommend you review lesson resources before attempting.`
            )}
          </p>

          <p className="gfg-good-luck">
            Good Luck! <br />
            <span className="gfg-team-signoff">Team UpSkillR</span>
          </p>
        </div>

        {/* Instructions for the Quiz */}
        <div className="gfg-section">
          <h2 className="gfg-section-heading">Instructions for the Quiz</h2>
          <ul className="gfg-instructions-list">
            <li>The duration of the quiz is <strong>{durationMins} minutes</strong>.</li>
            <li>There are a total of <strong>{totalQuestions} questions</strong>, with <strong>{totalMarks} maximum marks</strong>.</li>
            <li>For each multiple-choice question, select the appropriate option.</li>
            <li>You can navigate between questions and modify your answers any time during the active attempt.</li>
            <li>Your attempt will be automatically submitted when the countdown timer reaches zero.</li>
            <li>
              <strong>First Attempt Rule:</strong> You can retake the quiz unlimited times for practice. However, <strong>ONLY your FIRST successfully submitted attempt counts toward your official course marks and leaderboard rank</strong>. Subsequent attempts are safely stored in your practice history.
            </li>
            {quiz?.instructions && (
              <li>
                <strong>Instructor Note:</strong> {quiz.instructions}
              </li>
            )}
          </ul>
        </div>

        {/* Quiz Details */}
        <div className="gfg-section">
          <h2 className="gfg-section-heading">Quiz Details</h2>
          <div className="gfg-details-box">
            <p className="gfg-quiz-desc-text">
              Quiz marks will be added to your official course progress after your first submission. You can modify your answers any number of times before submitting during the test.
            </p>
            <div className="gfg-details-pills">
              <div className="gfg-detail-pill">
                <FileText size={16} color="var(--brand-primary, #10b981)" />
                <span>{totalQuestions} Questions</span>
              </div>
              <div className="gfg-detail-pill">
                <CheckCircle2 size={16} color="var(--brand-primary, #10b981)" />
                <span>{totalMarks} Marks</span>
              </div>
            </div>
          </div>
        </div>

        {/* Previous Attempt Summary (If Attempted) */}
        {hasAttempted && firstAttempt && (
          <div className="gfg-prev-attempt-box">
            <div className="gfg-prev-stats-group">
              <span className="gfg-prev-title">Official First Attempt Result</span>
              <span className="gfg-prev-score">
                {firstAttempt.totalScore} / {firstAttempt.maxScore} Marks ({firstAttempt.percentage}%)
              </span>
              <span className="gfg-prev-meta">
                Correct: {firstAttempt.correctCount} • Incorrect: {firstAttempt.incorrectCount} • Time: {formatTime(firstAttempt.timeTakenSeconds)} • Attempts: {attemptsCount}
              </span>
            </div>

            <button
              type="button"
              className="btn-gfg-secondary"
              onClick={onViewLeaderboard}
            >
              <BarChart3 size={16} />
              Open Leaderboard
            </button>
          </div>
        )}

        {/* ─── Report An Issue Button ─── */}
        <div className="gfg-report-issue-section">
          <button
            type="button"
            className="btn-report-issue"
            title="Report an Issue"
            onClick={() => {
              setIssueFeedback({ type: '', message: '' });
              setShowIssueModal(true);
            }}
          >
            <AlertTriangle size={15} />
            Report An Issue
          </button>
          <p className="report-issue-note">
            If you are facing any issue on this page, Please let us know.
          </p>
        </div>
      </div>

      {showIssueModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 100
          }}
          onClick={() => setShowIssueModal(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '460px',
              background: '#0d1411',
              color: '#f3f6f4',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: '14px',
              padding: '20px'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ margin: '0 0 8px', fontSize: '18px' }}>Report an Issue</h3>
            <p style={{ margin: '0 0 14px', fontSize: '13px', color: '#9aa9a0' }}>
              Describe the issue you encountered in <strong>{quiz?.title || 'this quiz'}</strong>. It will be sent to your course instructor.
            </p>
            <form onSubmit={handleReportIssueSubmit}>
              <textarea
                rows={4}
                placeholder="Describe the issue..."
                value={issueDesc}
                onChange={(e) => setIssueDesc(e.target.value)}
                required
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.14)',
                  background: '#090e0c',
                  color: '#f3f6f4',
                  fontSize: '13.5px',
                  marginBottom: '12px',
                  resize: 'vertical'
                }}
              />
              {issueFeedback.message && (
                <p style={{ margin: '0 0 12px', fontSize: '13px', color: issueFeedback.type === 'error' ? '#f87171' : '#4ade80' }}>
                  {issueFeedback.message}
                </p>
              )}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowIssueModal(false)}
                  style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: '#e2e8e4', cursor: 'pointer' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={issueSubmitting}
                  style={{ padding: '8px 16px', borderRadius: '8px', border: 'none', background: '#0A4F25', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
                >
                  {issueSubmitting ? 'Submitting...' : 'Submit Issue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default QuizInfoView;
