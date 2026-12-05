import { useState, useEffect, useRef, useCallback } from 'react';
import { useExamMode } from '../../hooks/useExamMode';
import {
  Clock,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  XCircle,
  AlertCircle,
  HelpCircle,
  CheckSquare,
  Award,
  RotateCcw,
  BookOpen,
  Trophy,
  Play,
  Lock,
  Layers,
  ShieldCheck
} from 'lucide-react';
import { API_BASE } from '../../config/api';
import { usePageLoading } from '../../context/useNavigationLoading';
import { navigateTo } from '../../utils/navigationHelper';
import './AssessmentTakingPage.css';

export const AssessmentTakingPage = ({
  courseId,
  assessmentId,
  attemptId = null
}) => {
  const [isLoading, setIsLoading] = useState(true);
  usePageLoading(isLoading, 'assessment-taking');
  const [error, setError] = useState(null);

  // Pre-start / details state (when !attemptId)
  const [detailsData, setDetailsData] = useState(null);
  const [attemptsHistory, setAttemptsHistory] = useState([]);
  const [isStarting, setIsStarting] = useState(false);
  const [learnerRank, setLearnerRank] = useState(null);
  const [rankLoading, setRankLoading] = useState(false);
  const [rankError, setRankError] = useState(false);

  // Active exam state (when attemptId)
  const [assessmentMeta, setAssessmentMeta] = useState(null);
  const [attemptMeta, setAttemptMeta] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState(() => {
    try {
      if (attemptId) {
        const saved = sessionStorage.getItem(`upskillr_ass_answers_${attemptId}`);
        return saved ? JSON.parse(saved) : {};
      }
    } catch {
      return {};
    }
    return {};
  });

  const [remainingSeconds, setRemainingSeconds] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRetaking, setIsRetaking] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [draftSyncStatus, setDraftSyncStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'

  // Review / Results state
  const [isReviewMode, setIsReviewMode] = useState(false);
  const [examReady, setExamReady] = useState(() => !!document.fullscreenElement);
  const [fullscreenError, setFullscreenError] = useState('');
  const [violationMessage, setViolationMessage] = useState('');
  const [departureWarning, setDepartureWarning] = useState('');
  const [resultData, setResultData] = useState(null);
  const [officialSummary, setOfficialSummary] = useState(null);
  const [reviewQuestions, setReviewQuestions] = useState([]);

  const autoSubmittedRef = useRef(false);
  const clockOffsetRef = useRef(0);
  const expiresAtMsRef = useRef(null);
  const answersRef = useRef(answers);
  const draftSyncTimerRef = useRef(null);

  useEffect(() => {
    answersRef.current = answers;
    if (attemptId && !isReviewMode) {
      try {
        sessionStorage.setItem(`upskillr_ass_answers_${attemptId}`, JSON.stringify(answers));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [answers, attemptId, isReviewMode]);

  const getAuthHeader = () => {
    const token = sessionStorage.getItem('upskillr_token') || localStorage.getItem('upskillr_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const handleBackToAssessments = useCallback(() => {
    navigateTo(`/learner/courses/${courseId}?tab=assessments`);
  }, [courseId]);

  const handleViewCourseLeaderboard = useCallback(() => {
    navigateTo(`/learner/courses/${courseId}?tab=leaderboard`);
  }, [courseId]);

  const handleViewAssessmentOverview = useCallback(() => {
    navigateTo(`/assessment/${courseId}/${assessmentId}`);
  }, [courseId, assessmentId]);

  // Debounced backend draft-answer sync so page reloads or timer expiry preserve answers
  const syncDraftAnswersToServer = useCallback(async (nextAnswers) => {
    if (!attemptId || isReviewMode) return;
    setDraftSyncStatus('saving');
    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/assessments/${assessmentId}/attempt/${attemptId}/answers`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include',
        body: JSON.stringify({ answers: nextAnswers })
      });
      setDraftSyncStatus(res.ok ? 'saved' : 'error');
    } catch {
      setDraftSyncStatus('error');
    }
  }, [courseId, assessmentId, attemptId, isReviewMode]);

  const scheduleDraftSync = useCallback((nextAnswers) => {
    setDraftSyncStatus('saving');
    if (draftSyncTimerRef.current) {
      clearTimeout(draftSyncTimerRef.current);
    }
    draftSyncTimerRef.current = setTimeout(() => {
      syncDraftAnswersToServer(nextAnswers);
    }, 450);
  }, [syncDraftAnswersToServer]);

  useEffect(() => {
    return () => {
      if (draftSyncTimerRef.current) {
        clearTimeout(draftSyncTimerRef.current);
      }
    };
  }, []);

  const fetchLeaderboardRank = useCallback(async () => {
    if (!courseId) return;
    setRankLoading(true);
    setRankError(false);
    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/course-leaderboard?page=1&limit=1`, {
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include'
      });
      const lbData = await res.json().catch(() => null);
      if (!res.ok || !lbData?.success) {
        setRankError(true);
        setLearnerRank(null);
        return;
      }
      const rankVal = lbData?.currentUserRank?.rank;
      const isEligible = Boolean(lbData?.currentLearnerStatus?.isEligible ?? rankVal);
      if (isEligible && Number.isInteger(rankVal) && rankVal > 0) {
        setLearnerRank(rankVal);
      } else {
        setLearnerRank(null);
      }
    } catch {
      setRankError(true);
      setLearnerRank(null);
    } finally {
      setRankLoading(false);
    }
  }, [courseId]);

  // Load either pre-start instructions OR active/finalized attempt
  const loadPageData = useCallback(async () => {
    if (!courseId || !assessmentId) return;
    setIsLoading(true);
    setError(null);
    setCurrentIndex(0);
    setShowConfirmModal(false);
    setDraftSyncStatus('idle');
    autoSubmittedRef.current = false;

    try {
      if (!attemptId) {
        // Pre-start Instructions Screen (+ Course Leaderboard rank)
        const [detailsRes] = await Promise.all([
          fetch(`${API_BASE}/courses/${courseId}/assessments/${assessmentId}/details`, {
            headers: {
              'Content-Type': 'application/json',
              ...getAuthHeader()
            },
            credentials: 'include'
          }),
          fetchLeaderboardRank()
        ]);
        const data = await detailsRes.json();
        if (!detailsRes.ok || !data.success) {
          throw new Error(data.message || 'Unable to load assessment details.');
        }
        setDetailsData(data.assessment);
        setAssessmentMeta({
          title: data.assessment.title,
          courseTitle: data.courseTitle,
          description: data.assessment.description,
          instructions: data.assessment.instructions,
          durationMinutes: data.assessment.durationMinutes,
          totalQuestions: data.assessment.questionCount,
          totalMarks: data.assessment.totalMarks,
          passThresholdPercent: data.assessment.passThresholdPercent
        });
        setAttemptsHistory(data.attempts || []);
        setIsReviewMode(false);
        return;
      }

      // Active attempt or finalized review
      const res = await fetch(`${API_BASE}/courses/${courseId}/assessments/${assessmentId}/attempt/${attemptId}`, {
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to retrieve assessment session.');
      }

      setAssessmentMeta(data.assessment);
      setAttemptMeta({
        attemptId: data.attemptId,
        attemptNumber: data.attemptNumber,
        attemptType: data.attemptType,
        startedAt: data.startedAt,
        expiresAt: data.expiresAt,
        durationMinutes: data.durationMinutes
      });

      if (data.isSubmitted && data.result) {
        try {
          sessionStorage.removeItem(`upskillr_ass_answers_${attemptId}`);
        } catch {
          // Ignore storage removal errors
        }
        setResultData(data.result);
        setOfficialSummary(data.officialAttempt || null);
        setReviewQuestions(data.review?.questions || []);
        setIsReviewMode(true);
      await exitFullscreenSafely();
        return;
      }

      // Active exam session
      setQuestions(data.assessment?.questions || []);
      setIsReviewMode(false);

      // Merge server draftAnswers + local sessionStorage safely
      const serverDraft = data.draftAnswers && typeof data.draftAnswers === 'object' ? data.draftAnswers : {};
      let localDraft = {};
      try {
        const stored = sessionStorage.getItem(`upskillr_ass_answers_${attemptId}`);
        if (stored) localDraft = JSON.parse(stored);
      } catch {
        localDraft = {};
      }
      const merged = { ...serverDraft, ...localDraft };
      setAnswers(merged);

      // Server-synchronized countdown initialization
      const serverNow = Number(data.serverTime) || Date.now();
      clockOffsetRef.current = serverNow - Date.now();
      const expMs = new Date(data.expiresAt).getTime();
      expiresAtMsRef.current = expMs;
      const rem = Math.max(0, Math.ceil((expMs - (Date.now() + clockOffsetRef.current)) / 1000));
      setRemainingSeconds(rem);
    } catch (err) {
      setError(err.message || 'Could not load assessment.');
    } finally {
      setIsLoading(false);
    }
  }, [courseId, assessmentId, attemptId, fetchLeaderboardRank]);

  // Keep course rank synced dynamically with competition on Instructions view
  useEffect(() => {
    if (attemptId) return;
    const handleSyncRank = () => {
      fetchLeaderboardRank();
    };
    window.addEventListener('focus', handleSyncRank);
    window.addEventListener('upskillr_points_updated', handleSyncRank);
    window.addEventListener('upskillr_leaderboard_updated', handleSyncRank);
    return () => {
      window.removeEventListener('focus', handleSyncRank);
      window.removeEventListener('upskillr_points_updated', handleSyncRank);
      window.removeEventListener('upskillr_leaderboard_updated', handleSyncRank);
    };
  }, [attemptId, fetchLeaderboardRank]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        loadPageData();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [loadPageData]);

  // Start or Resume Attempt from Instructions Screen / Retake
  const handleStartAssessment = async (e) => {
    if (e) e.preventDefault();
    if (isStarting || isRetaking) return;

    setIsStarting(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/assessments/${assessmentId}/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Could not start assessment.');
      }
      navigateTo(`/assessment/${courseId}/${assessmentId}/attempt/${data.attemptId}`);
    } catch (err) {
      setError(err.message || 'Unable to begin assessment.');
    } finally {
      setIsStarting(false);
    }
  };

  // Submit Assessment Attempt
  const handleSubmitAssessment = useCallback(async (isAutoTimeout = false) => {
    if (!attemptId || isSubmitting || autoSubmittedRef.current) return;
    if (isAutoTimeout) {
      autoSubmittedRef.current = true;
    }

    setIsSubmitting(true);
    setShowConfirmModal(false);

    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/assessments/${assessmentId}/attempt/${attemptId}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include',
        body: JSON.stringify({
          answers: answersRef.current,
          isTimeoutSubmit: Boolean(isAutoTimeout)
        })
      });

      const data = await res.json();

      if (!res.ok) {
        if (data?.code === 'DEADLINE_EXPIRED') {
          // Reload finalized attempt from backend
          await loadPageData();
          return;
        }
        throw new Error(data.message || 'Failed to submit assessment.');
      }

      try {
        sessionStorage.removeItem(`upskillr_ass_answers_${attemptId}`);
      } catch {
        // Ignore storage removal errors
      }

      setResultData(data.result);
      setOfficialSummary(data.officialAttempt || null);
      setReviewQuestions(data.review?.questions || []);
      setIsReviewMode(true);
      await exitFullscreenSafely();
      window.dispatchEvent(new Event('upskillr_points_updated'));
      window.dispatchEvent(new Event('upskillr_leaderboard_updated'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setError(err.message || 'Submission failed. Please try again.');
      autoSubmittedRef.current = false;
    } finally {
      setIsSubmitting(false);
    }
  }, [courseId, assessmentId, attemptId, isSubmitting, loadPageData]);

  // Retake Handler from Results screen
  const handleRetakeAssessment = async () => {
    if (isRetaking) return;
    setIsRetaking(true);
    try {
      const res = await fetch(`${API_BASE}/courses/${courseId}/assessments/${assessmentId}/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to start practice retake.');
      }
      navigateTo(`/assessment/${courseId}/${assessmentId}/attempt/${data.attemptId}`);
    } catch (err) {
      setError(err.message || 'Unable to start retake attempt.');
    } finally {
      setIsRetaking(false);
    }
  };

  const handleViolationSubmit = useCallback(async (reason) => {
    if (isReviewMode || !attemptId) return;
    try {
      setIsSubmitting(true);
      const res = await fetch(`${API_BASE}/courses/${courseId}/assessments/${assessmentId}/attempt/${attemptId}/violation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeader()
        },
        credentials: 'include',
        body: JSON.stringify({ reason })
      });
      const data = await res.json();
      sessionStorage.removeItem(`upskillr_assess_answers_${attemptId}`);
      setViolationMessage(
        data.message || 'Assessment automatically submitted with 0 marks due to an examination rule violation.'
      );
      setIsReviewMode(true);
    } catch (err) {
      console.error('Assessment violation submit error:', err);
      setViolationMessage('Assessment automatically submitted with 0 marks due to an examination rule violation.');
      setIsReviewMode(true);
    } finally {
      setIsSubmitting(false);
    }
  }, [courseId, assessmentId, attemptId, isReviewMode]);

  const { requestFullscreen, exitFullscreenSafely, examProtectionProps } = useExamMode({
    isExamActive: examReady && !isReviewMode && !isSubmitting && !!attemptId,
    onViolation: handleViolationSubmit,
    onWarning: (msg) => setDepartureWarning(msg)
  });

  // Wall-clock server-synchronized countdown timer (immune to tab switching throttling)
  useEffect(() => {
    if (!examReady || !attemptId || isLoading || isReviewMode || isSubmitting || !expiresAtMsRef.current) return;

    const tick = () => {
      if (!expiresAtMsRef.current) return;
      const serverNow = Date.now() + clockOffsetRef.current;
      const rem = Math.max(0, Math.ceil((expiresAtMsRef.current - serverNow) / 1000));
      setRemainingSeconds(rem);
      if (rem <= 0 && !autoSubmittedRef.current) {
        handleSubmitAssessment(true);
      }
    };

    tick();
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, [attemptId, isLoading, isReviewMode, isSubmitting, handleSubmitAssessment]);

  const formatTimer = (sec) => {
    if (sec === null || sec === undefined) return '--:--';
    const hrs = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    if (hrs > 0) {
      return `${hrs}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const formatDurationText = (sec) => {
    if (!sec && sec !== 0) return '0s';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    if (m > 0 && s > 0) return `${m}m ${s}s`;
    if (m > 0) return `${m}m`;
    return `${s}s`;
  };

  const formatDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '—';
    }
  };

  const getTimerClass = () => {
    if (remainingSeconds === null) return 'normal';
    if (remainingSeconds <= 60) return 'danger';
    if (remainingSeconds <= 180) return 'warning';
    return 'normal';
  };

  const handleSelectOption = (qKey, optIdx, isMulti) => {
    setAnswers((prev) => {
      let nextVal;
      if (isMulti) {
        const cur = Array.isArray(prev[qKey]) ? [...prev[qKey]] : [];
        nextVal = cur.includes(optIdx)
          ? cur.filter(x => x !== optIdx)
          : [...cur, optIdx].sort((a, b) => a - b);
      } else {
        nextVal = optIdx;
      }
      const next = { ...prev, [qKey]: nextVal };
      scheduleDraftSync(next);
      return next;
    });
  };

  const handleTextAnswerChange = (qKey, textVal) => {
    setAnswers((prev) => {
      const next = { ...prev, [qKey]: textVal };
      scheduleDraftSync(next);
      return next;
    });
  };

  const handleClearAnswer = (qKey) => {
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[qKey];
      scheduleDraftSync(next);
      return next;
    });
  };

  if (isLoading) {
    return null;
  }

  if (error) {
    return (
      <div className="assessment-taking-page centered-state">
        <div className="assessment-error-dialog">
          <AlertCircle size={40} className="ass-error-icon" />
          <h2>Assessment Unavailable</h2>
          <p>{error}</p>
          <button type="button" className="btn-ass-primary" onClick={handleBackToAssessments}>
            <ArrowLeft size={16} />
            <span>Back to Course Assessments</span>
          </button>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════
  // MODE 1: PRE-START ASSESSMENT INSTRUCTIONS & ATTEMPT OVERVIEW
  // ══════════════════════════════════════════════════════════════════
  if (!attemptId && detailsData) {
    const isUnlocked = Boolean(detailsData.unlocked);
    const hasOfficial = Boolean(detailsData.hasCompletedOfficial && detailsData.officialAttempt);
    const activeAttempt = detailsData.activeAttempt;
    const reqMods = detailsData.prerequisiteInfo?.requiredModules || [];

    return (
      <div className="assessment-taking-page review-mode">
        {violationMessage && (
          <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#ef4444', padding: '12px 16px', borderRadius: '8px', margin: '16px auto', maxWidth: '860px', fontWeight: 600 }}>
            {violationMessage}
          </div>
        )}
        <header className="ass-top-bar">
          <div className="ass-top-left">
            <button type="button" className="btn-ass-back" onClick={handleBackToAssessments}>
              <ArrowLeft size={16} />
              <span>Back to Course Assessments</span>
            </button>
            <div className="ass-header-divider" />
            <div className="ass-top-meta">
              <h2 className="ass-top-title">{detailsData.title}</h2>
              <p className="ass-top-subtitle">{assessmentMeta?.courseTitle || 'Course Assessment'}</p>
            </div>
          </div>

          <div className="ass-top-right">
            <button type="button" className="btn-ass-secondary" onClick={handleViewCourseLeaderboard}>
              <Trophy size={16} />
              <span>Course Leaderboard</span>
            </button>
          </div>
        </header>

        <main className="ass-scroll-body">
          <div className="ass-prestart-container">
            {/* Hero Overview Card */}
            <section className="ass-overview-hero-card">
              <div className="ass-prestart-header-row">
                <div>
                  <span className="ass-overline">Course Milestone Assessment</span>
                  <h1 className="ass-prestart-title">{detailsData.title}</h1>
                  {detailsData.description && (
                    <p className="ass-prestart-desc">{detailsData.description}</p>
                  )}
                </div>

                <span className={`ass-status-badge ${isUnlocked ? 'unlocked' : 'locked'}`}>
                  {isUnlocked ? <ShieldCheck size={15} /> : <Lock size={15} />}
                  <span>
                    {!isUnlocked
                      ? 'Locked'
                      : activeAttempt
                        ? 'Published • Attempt In Progress'
                        : hasOfficial
                          ? 'Published • Retakes Open'
                          : 'Published • Ready to Begin'}
                  </span>
                </span>
              </div>

              <div className="ass-prestart-metrics">
                <div className="ass-prestart-metric">
                  <Clock size={16} />
                  <div>
                    <span className="m-label">Duration</span>
                    <span className="m-val">{detailsData.durationMinutes} min</span>
                  </div>
                </div>
                <div className="ass-prestart-metric">
                  <HelpCircle size={16} />
                  <div>
                    <span className="m-label">Total Questions</span>
                    <span className="m-val">{detailsData.questionCount}</span>
                  </div>
                </div>
                <div className="ass-prestart-metric">
                  <Award size={16} />
                  <div>
                    <span className="m-label">Total Marks</span>
                    <span className="m-val">{detailsData.totalMarks}</span>
                  </div>
                </div>
                <div className="ass-prestart-metric">
                  <Trophy size={16} />
                  <div>
                    <span className="m-label">Your Rank</span>
                    <span
                      className="m-val"
                      title={
                        rankError
                          ? 'Unable to load current course rank'
                          : learnerRank
                            ? `Current Course Leaderboard Rank #${learnerRank}`
                            : 'Attempt any quiz or assessment to earn a rank'
                      }
                    >
                      {rankLoading
                        ? '...'
                        : rankError
                          ? 'Unavailable'
                          : learnerRank
                            ? `#${learnerRank}`
                            : hasOfficial
                              ? 'Unavailable'
                              : '-'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Instructions */}
              <div className="ass-instructions-panel">
                <h3>
                  <BookOpen size={16} />
                  <span>Assessment Instructions</span>
                </h3>
                {detailsData.instructions && detailsData.instructions.trim() && (
                  <p className="ass-instructions-text">{detailsData.instructions}</p>
                )}
                <ul className="ass-instructions-list">
                  <li>You will have <strong>{detailsData.durationMinutes} minutes</strong> once the assessment begins.</li>
                  <li>The countdown timer is controlled by the server and continues across browser refreshes or tab switches.</li>
                  <li>The assessment automatically submits when the timer reaches <strong>00:00</strong>.</li>
                  <li>Your first submitted attempt counts as your permanent <strong>Official Score</strong> for the Course Leaderboard.</li>
                </ul>
              </div>

              {/* Official Examination Policy */}
              <div className="ass-policy-callout">
                <AlertCircle size={17} />
                <div className="ass-policy-content">
                  <strong>Official Examination Policy</strong>
                  <p>
                    {hasOfficial ? (
                      <>
                        Your first attempt ({detailsData.officialAttempt.obtainedMarks}/{detailsData.officialAttempt.totalMarks} &bull; {detailsData.officialAttempt.percentage}%) is permanently recorded as your official Course Leaderboard score. You may retake this assessment for practice; subsequent attempts are tracked separately and never replace your official score.
                      </>
                    ) : (
                      <>
                        The first submitted attempt determines your official Course Leaderboard score. You can retake the assessment for practice at any time after finishing, and subsequent attempts do not replace your original official score.
                      </>
                    )}
                  </p>
                </div>
              </div>

              {/* Prerequisite Module Breakdown */}
              <div className={`ass-prereq-panel ${isUnlocked ? 'done' : 'locked'}`}>
                <div className="ass-prereq-top">
                  <h4>
                    <Layers size={15} />
                    <span>Prerequisite Modules</span>
                  </h4>
                  {!isUnlocked ? (
                    <span className="ass-lock-warn">
                      {(detailsData.prerequisiteInfo?.incompleteModules || []).length} of {reqMods.length} module{reqMods.length === 1 ? '' : 's'} incomplete
                    </span>
                  ) : (
                    <span className="ass-prereq-ready">
                      {reqMods.length > 0 ? 'All prerequisites completed' : 'No prerequisites required'}
                    </span>
                  )}
                </div>

                {!isUnlocked && (
                  <div className="ass-locked-banner" role="alert">
                    <Lock size={18} aria-hidden="true" />
                    <div className="ass-locked-banner-body">
                      <strong>Assessment Locked</strong>
                      <p>Complete all prerequisite modules to unlock this assessment.</p>
                    </div>
                  </div>
                )}

                {reqMods.length > 0 ? (
                  <div className="ass-prereq-grid">
                    {reqMods.map((m, idx) => {
                      const pct = m.isCompleted ? 100 : (m.progressPercentage || 0);
                      const completedItems = Number(m.completedItems) || 0;
                      const totalItems = Number(m.totalItems) || 0;
                      const statusLabel = m.isCompleted
                        ? 'Completed'
                        : pct > 0
                          ? 'In Progress'
                          : 'Not Started';

                      return (
                        <div key={m._id} className={`ass-prereq-chip ${m.isCompleted ? 'done' : 'pending'}`}>
                          <div className="ass-prereq-chip-head">
                            <span className="chip-code">Module {m.orderNumber || idx + 1}</span>
                            <span className={`chip-status ${m.isCompleted ? 'done' : 'pending'}`}>
                              {statusLabel} &bull; {pct}%
                            </span>
                          </div>
                          <span className="chip-title">{m.title}</span>
                          {totalItems > 0 && (
                            <span className="chip-sub-progress">
                              {completedItems} / {totalItems} items completed ({pct}%)
                            </span>
                          )}
                          <div className="chip-progress-track" aria-hidden="true">
                            <div className="chip-progress-fill" style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="ass-prereq-empty">No prerequisite modules are required for this assessment. You can begin whenever you are ready.</p>
                )}
              </div>

              {/* Action Row */}
              <div className="ass-prestart-actions">
                {!isUnlocked ? (
                  <div className="ass-locked-action-group">
                    <button
                      type="button"
                      className="btn-ass-primary locked"
                      disabled
                      aria-disabled="true"
                      title="Complete all prerequisite modules to unlock this assessment."
                    >
                      <Lock size={16} />
                      <span>{hasOfficial ? 'Retake Assessment' : 'Start Assessment'}</span>
                    </button>
                    <p className="ass-locked-action-reason" role="note">
                      Complete all prerequisite modules above ({(detailsData.prerequisiteInfo?.incompleteModules || []).length} remaining) to unlock and start this assessment.
                    </p>
                  </div>
                ) : activeAttempt ? (
                  <button
                    type="button"
                    className="btn-ass-primary"
                    onClick={() => navigateTo(`/assessment/${courseId}/${assessmentId}/attempt/${activeAttempt.attemptId}`)}
                  >
                    <Clock size={16} />
                    <span>Resume Assessment</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-ass-primary"
                    onClick={handleStartAssessment}
                    disabled={isStarting}
                  >
                    {hasOfficial ? <RotateCcw size={16} /> : <Play size={16} />}
                    <span>
                      {isStarting
                        ? 'Starting Session...'
                        : hasOfficial
                          ? 'Retake Assessment'
                          : 'Start Assessment'}
                    </span>
                  </button>
                )}

                {hasOfficial && (
                  <button
                    type="button"
                    className="btn-ass-secondary"
                    onClick={() =>
                      navigateTo(`/assessment/${courseId}/${assessmentId}/attempt/${detailsData.officialAttempt.attemptId}`)
                    }
                  >
                    <Award size={16} />
                    <span>View Official Results</span>
                  </button>
                )}
              </div>
            </section>

            {/* Previous Attempts Table if any */}
            {attemptsHistory.length > 0 && (
              <section className="ass-history-card">
                <h3>Your Attempt History</h3>
                <div className="ass-history-table-wrap">
                  <table className="ass-history-table">
                    <thead>
                      <tr>
                        <th>Attempt</th>
                        <th>Category</th>
                        <th>Marks</th>
                        <th>Percentage</th>
                        <th>Submitted On</th>
                        <th className="text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {attemptsHistory.map((att) => (
                        <tr key={att.attemptId}>
                          <td className="font-bold">Attempt #{att.attemptNumber}</td>
                          <td>
                            <span className={`att-type-pill ${att.attemptType === 'OFFICIAL' ? 'official' : 'practice'}`}>
                              {att.attemptType === 'OFFICIAL' ? 'Official' : 'Retake'}
                            </span>
                          </td>
                          <td className="font-mono">{att.obtainedMarks} / {att.totalMarks}</td>
                          <td className="font-mono">{att.percentage}%</td>
                          <td>{formatDate(att.submittedAt)}</td>
                          <td className="text-right">
                            <button
                              type="button"
                              className="btn-history-view"
                              onClick={() =>
                                navigateTo(`/assessment/${courseId}/${assessmentId}/attempt/${att.attemptId}`)
                              }
                            >
                              View Results
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        </main>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════
  // MODE 2: RESULTS & QUESTION-BY-QUESTION REVIEW
  // ══════════════════════════════════════════════════════════════════
  if (isReviewMode && resultData) {
    const isOfficial = Boolean(resultData.isOfficial || resultData.attemptType === 'OFFICIAL');

    return (
      <div className="assessment-taking-page review-mode">
        {violationMessage && (
          <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#ef4444', padding: '12px 16px', borderRadius: '8px', margin: '16px auto', maxWidth: '860px', fontWeight: 600 }}>
            {violationMessage}
          </div>
        )}
        <header className="ass-top-bar">
          <div className="ass-top-left">
            <button type="button" className="btn-ass-back" onClick={handleBackToAssessments}>
              <ArrowLeft size={16} />
              <span>Course Assessments</span>
            </button>
            <div className="ass-header-divider" />
            <div className="ass-top-meta">
              <h2 className="ass-top-title">{assessmentMeta?.title || 'Assessment'} — Results</h2>
              <p className="ass-top-subtitle">
                {assessmentMeta?.courseTitle} &bull; Attempt #{resultData.attemptNumber} ({isOfficial ? 'Official Score' : 'Practice Retake'})
              </p>
            </div>
          </div>

          <div className="ass-top-right">
            <button type="button" className="btn-ass-outline" onClick={handleViewCourseLeaderboard}>
              <Trophy size={16} />
              <span>View Course Leaderboard</span>
            </button>
            <button
              type="button"
              className="btn-ass-primary"
              onClick={handleRetakeAssessment}
              disabled={isRetaking}
            >
              <RotateCcw size={16} />
              <span>{isRetaking ? 'Starting...' : 'Retake Assessment'}</span>
            </button>
          </div>
        </header>

        <div className="ass-scroll-body">
          <div className="ass-review-wrapper">
            {/* Hero Result Card */}
            <section className="ass-result-hero-card">
              <div className="ass-result-top-row">
                <div>
                  <span className="ass-overline">
                    {assessmentMeta?.courseTitle} &bull; Attempt #{resultData.attemptNumber}
                  </span>
                  <h1 className="ass-result-title">{assessmentMeta?.title || 'Assessment'}</h1>
                </div>

                <div className="ass-result-badges">
                  <span className={`att-type-pill ${isOfficial ? 'official' : 'practice'}`}>
                    <Award size={14} />
                    <span>{isOfficial ? 'Official Score' : 'Practice Retake'}</span>
                  </span>
                </div>
              </div>

              <div className="ass-score-hero-row">
                <div className="ass-score-numbers">
                  <span className="score-obtained">{resultData.obtainedMarks}</span>
                  <span className="score-max"> / {resultData.totalMarks} Marks</span>
                </div>
                <div className="ass-score-pct-wrap">
                  <span className="ass-score-pct">{resultData.percentage}%</span>
                </div>
              </div>

              <div className="ass-result-metrics-grid">
                <div className="ass-metric-cell">
                  <span className="cell-label">Total Questions</span>
                  <span className="cell-value">{resultData.totalQuestions || reviewQuestions.length}</span>
                </div>
                <div className="ass-metric-cell">
                  <span className="cell-label">Correct Answers</span>
                  <span className="cell-value correct">{resultData.correctCount ?? 0}</span>
                </div>
                <div className="ass-metric-cell">
                  <span className="cell-label">Incorrect Answers</span>
                  <span className="cell-value incorrect">{resultData.incorrectCount ?? 0}</span>
                </div>
                <div className="ass-metric-cell">
                  <span className="cell-label">Unanswered</span>
                  <span className="cell-value">{resultData.unansweredCount ?? 0}</span>
                </div>
                <div className="ass-metric-cell">
                  <span className="cell-label">Time Taken</span>
                  <span className="cell-value">{formatDurationText(resultData.timeTakenSeconds)}</span>
                </div>
                <div className="ass-metric-cell">
                  <span className="cell-label">Status</span>
                  <span className="cell-value date">
                    {resultData.submissionStatus === 'timed_out' ? 'Auto-Submitted (Timeout)' : formatDate(resultData.submittedAt)}
                  </span>
                </div>
              </div>

              <div className="ass-policy-callout">
                <AlertCircle size={16} />
                <span>
                  {isOfficial ? (
                    <>
                      <strong>Official Leaderboard Score Recorded:</strong> This first attempt ({resultData.obtainedMarks}/{resultData.totalMarks}) permanently counts toward your Course Leaderboard score. Any subsequent attempts are recorded separately as practice retakes.
                    </>
                  ) : (
                    <>
                      <strong>Practice Retake Notice:</strong> This is a practice retake and does not modify your official leaderboard standing
                      {officialSummary ? ` (Official Attempt #1 Score: ${officialSummary.obtainedMarks}/${officialSummary.totalMarks} • ${officialSummary.percentage}%)` : ''}.
                    </>
                  )}
                </span>
              </div>

              <div className="ass-result-actions-row">
                <button type="button" className="btn-ass-primary" onClick={handleViewCourseLeaderboard}>
                  <Trophy size={16} />
                  <span>View Course Leaderboard</span>
                </button>
                <button type="button" className="btn-ass-secondary" onClick={handleViewAssessmentOverview}>
                  <BookOpen size={16} />
                  <span>Assessment Overview</span>
                </button>
                <button type="button" className="btn-ass-secondary" onClick={handleBackToAssessments}>
                  <ArrowLeft size={16} />
                  <span>Back to Course Assessments</span>
                </button>
              </div>
            </section>

            {/* Question-by-Question Review */}
            <section className="ass-review-questions-block">
              <div className="review-block-head">
                <h2>Answer Review &amp; Explanations</h2>
                <p>Compare your selected answers against the verified instructor solutions.</p>
              </div>

              <div className="review-cards-stack">
                {reviewQuestions.map((q, idx) => {
                  const isMulti = q.type === 'multiple_response';
                  const isText = q.type === 'short_answer' || q.type === 'long_answer';
                  const isAnswered = Boolean(q.isAnswered);
                  const isCorrect = Boolean(q.isCorrect);

                  return (
                    <div
                      key={q.questionId || idx}
                      className={`ass-review-q-card ${
                        isCorrect ? 'is-correct' : !isAnswered ? 'is-unanswered' : 'is-incorrect'
                      }`}
                    >
                      <div className="review-q-card-top">
                        <span className="review-q-pill">
                          Question {idx + 1} of {reviewQuestions.length}
                        </span>
                        <div className="review-q-chips">
                          {isCorrect ? (
                            <span className="q-chip correct">
                              <CheckCircle2 size={14} />
                              <span>Correct (+{q.marksAwarded} Marks)</span>
                            </span>
                          ) : !isAnswered ? (
                            <span className="q-chip unanswered">
                              <HelpCircle size={14} />
                              <span>Unanswered (0 / {q.maxMarks})</span>
                            </span>
                          ) : (
                            <span className="q-chip incorrect">
                              <XCircle size={14} />
                              <span>Incorrect (0 / {q.maxMarks})</span>
                            </span>
                          )}
                          <span className="q-marks-tag">{q.marksAwarded} / {q.maxMarks} Marks</span>
                        </div>
                      </div>

                      <h3 className="review-q-text">{q.questionText}</h3>

                      {isText ? (
                        <div className="review-text-answers">
                          <div className="review-text-row">
                            <span className="lbl">Your Answer:</span>
                            <span className="val">{isAnswered ? String(q.studentAnswer) : 'No response submitted'}</span>
                          </div>
                          {q.correctAnswer && (
                            <div className="review-text-row correct">
                              <span className="lbl">Correct Answer:</span>
                              <span className="val">{String(q.correctAnswer)}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="review-options-stack">
                          {(q.options || []).map((opt, optIdx) => {
                            const isSelected = isMulti
                              ? Array.isArray(q.studentAnswer) && q.studentAnswer.map(Number).includes(optIdx)
                              : q.studentAnswer !== null && q.studentAnswer !== undefined && q.studentAnswer !== '' && Number(q.studentAnswer) === optIdx;

                            const isCorrectOpt = isMulti
                              ? Array.isArray(q.correctAnswer) && q.correctAnswer.map(Number).includes(optIdx)
                              : q.correctAnswer !== null && q.correctAnswer !== undefined && q.correctAnswer !== '' && Number(q.correctAnswer) === optIdx;

                            let optCls = 'ass-review-opt neutral';
                            if (isCorrectOpt) {
                              optCls = isSelected ? 'ass-review-opt correct-selected' : 'ass-review-opt correct-solution';
                            } else if (isSelected && !isCorrectOpt) {
                              optCls = 'ass-review-opt incorrect-selected';
                            }

                            return (
                              <div key={optIdx} className={optCls}>
                                <div className="opt-left">
                                  <span className="opt-letter">{String.fromCharCode(65 + optIdx)}</span>
                                  <span className="opt-label">{opt}</span>
                                </div>
                                <div className="opt-badges">
                                  {isCorrectOpt && isSelected && (
                                    <span className="opt-pill correct">
                                      <CheckCircle2 size={13} />
                                      <span>Selected &bull; Correct</span>
                                    </span>
                                  )}
                                  {isCorrectOpt && !isSelected && (
                                    <span className="opt-pill solution">
                                      <CheckCircle2 size={13} />
                                      <span>Correct Answer</span>
                                    </span>
                                  )}
                                  {isSelected && !isCorrectOpt && (
                                    <span className="opt-pill incorrect">
                                      <XCircle size={13} />
                                      <span>Your Answer</span>
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {q.explanation && q.explanation.trim() && (
                        <div className="review-explanation-panel">
                          <div className="exp-title">
                            <BookOpen size={15} />
                            <span>Explanation</span>
                          </div>
                          <p>{q.explanation}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════
  // MODE 3: ACTIVE SERVER-TIMED ASSESSMENT WORKSPACE
  // ══════════════════════════════════════════════════════════════════
  const currentQ = questions[currentIndex] || {};
  const currentKey = currentQ._id ? String(currentQ._id) : String(currentIndex);
  const qType = String(currentQ.type || 'mcq').toLowerCase();
  const isMulti = qType === 'multiple_response';
  const isText = qType === 'short_answer' || qType === 'long_answer';
  const selectedAnswer = answers[currentKey];

  const isQuestionAnswered = (q, idx) => {
    const k = q._id ? String(q._id) : String(idx);
    const val = answers[k];
    if (Array.isArray(val)) return val.length > 0;
    if (typeof val === 'string') return val.trim().length > 0;
    return val !== undefined && val !== null && val !== '';
  };

  const totalQuestions = questions.length;
  const answeredCount = questions.filter((q, i) => isQuestionAnswered(q, i)).length;
  const unansweredCount = Math.max(0, totalQuestions - answeredCount);

  if (!isReviewMode && !examReady) {
    return (
      <div className="assessment-taking-page centered-state">
        <div
          className="assess-error-card"
          style={{
            maxWidth: '540px',
            width: '100%',
            textAlign: 'left',
            padding: '28px 32px',
            borderRadius: '16px',
            backgroundColor: '#0c1410',
            border: '1px solid rgba(34, 197, 94, 0.32)',
            boxShadow: '0 20px 50px rgba(0, 0, 0, 0.55)'
          }}
        >
          <h2 style={{ marginBottom: '14px', color: '#4ade80', fontSize: '20px', fontWeight: 700 }}>
            Examination Rules
          </h2>
          <ul style={{ marginBottom: '22px', paddingLeft: '20px', lineHeight: 1.75, fontSize: '14.5px', color: '#d7e0db' }}>
            <li>Your examination will run in fullscreen mode.</li>
            <li>Switching browser tabs or minimizing the browser will result in automatic submission.</li>
            <li>Exiting fullscreen mode will result in automatic submission.</li>
            <li>If a violation is detected, your attempt will be submitted with <strong>0 marks</strong>.</li>
            <li>Copying or pasting examination content is restricted.</li>
          </ul>
          {fullscreenError && (
            <p style={{ color: '#f87171', marginBottom: '16px', fontSize: '0.9rem' }}>{fullscreenError}</p>
          )}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button
              style={{
                backgroundColor: '#0A4F25',
                color: '#ffffff',
                minHeight: '44px',
                padding: '10px 22px',
                borderRadius: '10px',
                border: '1px solid rgba(34, 197, 94, 0.45)',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '14px'
              }}
              onClick={async () => {
                setFullscreenError('');
                const ok = await requestFullscreen();
                if (!ok) {
                  setFullscreenError('Fullscreen permission was denied. Please allow fullscreen and try again.');
                  return;
                }
                setExamReady(true);
              }}
            >
              I Understand, Start Exam
            </button>
            <button
              type="button"
              style={{
                minHeight: '44px',
                padding: '10px 20px',
                borderRadius: '10px',
                border: '1px solid rgba(255, 255, 255, 0.18)',
                backgroundColor: 'rgba(255, 255, 255, 0.04)',
                color: '#e2e8e4',
                cursor: 'pointer',
                fontWeight: 500,
                fontSize: '14px'
              }}
              onClick={() => window.history.back()}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="assessment-taking-page active-mode" {...examProtectionProps}>
      {departureWarning && (
        <div style={{ background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.45)', color: '#f59e0b', padding: '10px 16px', borderRadius: '8px', margin: '12px auto 0', maxWidth: '900px', fontWeight: 600, fontSize: '0.9rem' }}>
          <strong>Warning: Examination Violation</strong> — {departureWarning}
        </div>
      )}
      {/* Top Bar */}
      <header className="ass-top-bar">
        <div className="ass-top-left">
          <span className="ass-brand-mark">UpSkillR</span>
          <div className="ass-header-divider" />
          <div className="ass-top-meta">
            <h2 className="ass-top-title">{assessmentMeta?.title || 'Assessment'}</h2>
            <p className="ass-top-subtitle">
              {assessmentMeta?.courseTitle} &bull; Question {currentIndex + 1} of {totalQuestions}
              {' '}&bull; {attemptMeta?.attemptType === 'RETAKE' ? `Retake #${attemptMeta.attemptNumber}` : 'Official Attempt'}
            </p>
          </div>
        </div>

        <div className="ass-top-center">
          <div className={`ass-timer-pill ${getTimerClass()}`} aria-live="polite">
            <Clock size={16} />
            <span>{formatTimer(remainingSeconds)}</span>
          </div>
          <span
            className={`ass-submission-status ${isSubmitting ? 'submitting' : draftSyncStatus}`}
            aria-live="polite"
          >
            {isSubmitting
              ? 'Submitting...'
              : draftSyncStatus === 'saving'
                ? 'Saving progress...'
                : draftSyncStatus === 'saved'
                  ? 'In Progress • Saved'
                  : draftSyncStatus === 'error'
                    ? 'In Progress • Local Copy'
                    : 'In Progress'}
          </span>
        </div>

        <div className="ass-top-right">
          <button
            type="button"
            className="btn-ass-primary"
            onClick={() => setShowConfirmModal(true)}
            disabled={isSubmitting}
          >
            <CheckSquare size={16} />
            <span>{isSubmitting ? 'Submitting...' : 'Submit Assessment'}</span>
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="ass-exam-workspace">
        <main className="ass-question-stage">
          <div className="ass-q-meta-row">
            <div className="ass-q-meta-left">
              <span className="ass-q-counter-pill">
                Question {currentIndex + 1} of {totalQuestions}
              </span>
              <span className="ass-q-type-tag">
                {isMulti ? 'Multiple Response (Select all that apply)' : qType === 'true_false' ? 'True / False' : isText ? 'Written Response' : 'Single Choice MCQ'}
              </span>
            </div>
            <span className="ass-q-marks-pill">
              <Award size={14} />
              <span>{currentQ.marks || 1} {(currentQ.marks || 1) === 1 ? 'Mark' : 'Marks'}</span>
            </span>
          </div>

          <h2 className="ass-q-prompt">{currentQ.questionText}</h2>

          {isText ? (
            <div className="ass-text-answer-wrap">
              <textarea
                className="ass-text-answer-input"
                rows={4}
                placeholder="Type your response here..."
                value={typeof selectedAnswer === 'string' ? selectedAnswer : ''}
                onChange={(e) => handleTextAnswerChange(currentKey, e.target.value)}
              />
            </div>
          ) : (
            <div className="ass-options-grid">
              {(currentQ.options || []).map((opt, optIdx) => {
                const isSelected = isMulti
                  ? Array.isArray(selectedAnswer) && selectedAnswer.includes(optIdx)
                  : selectedAnswer === optIdx;
                const optImage = (currentQ.optionImages || [])[optIdx];

                return (
                  <button
                    key={optIdx}
                    type="button"
                    className={`ass-option-card ${isSelected ? 'selected' : ''}`}
                    onClick={() => handleSelectOption(currentKey, optIdx, isMulti)}
                  >
                    <span className={`ass-option-marker ${isMulti ? 'square' : 'circle'}`}>
                      {isMulti && isSelected ? '✓' : String.fromCharCode(65 + optIdx)}
                    </span>
                    <div className="ass-option-content">
                      <span className="ass-option-text">{opt}</span>
                      {optImage && (
                        <img src={optImage} alt={`Option ${String.fromCharCode(65 + optIdx)}`} className="ass-option-img" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Question Footer Navigation */}
          <div className="ass-q-nav-bar">
            <button
              type="button"
              className="btn-ass-secondary"
              onClick={() => setCurrentIndex(prev => Math.max(0, prev - 1))}
              disabled={currentIndex === 0}
            >
              <ArrowLeft size={16} />
              <span>Previous Question</span>
            </button>

            {isQuestionAnswered(currentQ, currentIndex) && (
              <button
                type="button"
                className="btn-ass-clear"
                onClick={() => handleClearAnswer(currentKey)}
              >
                Clear Answer
              </button>
            )}

            {currentIndex < totalQuestions - 1 ? (
              <button
                type="button"
                className="btn-ass-primary"
                onClick={() => setCurrentIndex(prev => Math.min(totalQuestions - 1, prev + 1))}
              >
                <span>Next Question</span>
                <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                className="btn-ass-primary"
                onClick={() => setShowConfirmModal(true)}
              >
                <span>Review &amp; Submit</span>
                <CheckSquare size={16} />
              </button>
            )}
          </div>
        </main>

        {/* Question Palette Sidebar (remains visible & stacked on tablet/mobile) */}
        <aside className="ass-palette-sidebar" aria-label="Question Navigation Palette">
          <div className="palette-head">
            <h3>Question Navigator</h3>
            <div className="palette-legend">
              <span><i className="dot answered" /> Answered ({answeredCount})</span>
              <span><i className="dot remaining" /> Unanswered ({unansweredCount})</span>
            </div>
          </div>

          <div className="ass-palette-grid">
            {questions.map((q, idx) => {
              const answered = isQuestionAnswered(q, idx);
              const active = idx === currentIndex;
              return (
                <button
                  key={q._id || idx}
                  type="button"
                  className={`ass-palette-btn ${answered ? 'answered' : ''} ${active ? 'current' : ''}`}
                  onClick={() => setCurrentIndex(idx)}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <div className="palette-submit-box">
            <button
              type="button"
              className="btn-ass-primary full-width"
              onClick={() => setShowConfirmModal(true)}
              disabled={isSubmitting}
            >
              <CheckSquare size={16} />
              <span>Finish &amp; Submit</span>
            </button>
          </div>
        </aside>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="ass-modal-backdrop" onClick={() => !isSubmitting && setShowConfirmModal(false)}>
          <div className="ass-confirm-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>Submit Assessment?</h3>
            <p>
              {attemptMeta?.attemptType === 'RETAKE'
                ? 'Are you sure you want to finish this practice retake? Retake results do not alter your official Course Leaderboard score.'
                : 'Are you sure you want to submit your official attempt? Once finalized, your score will be permanently recorded for the Course Leaderboard.'}
            </p>
            <div className="ass-confirm-stats">
              <span>Answered: <strong>{answeredCount}</strong> / {totalQuestions}</span>
              <span>Time Left: <strong>{formatTimer(remainingSeconds)}</strong></span>
            </div>
            <div className="ass-confirm-actions">
              <button
                type="button"
                className="btn-ass-secondary"
                onClick={() => setShowConfirmModal(false)}
                disabled={isSubmitting}
              >
                Continue Attempt
              </button>
              <button
                type="button"
                className="btn-ass-primary"
                onClick={() => handleSubmitAssessment(false)}
                disabled={isSubmitting}
              >
                {isSubmitting ? 'Evaluating...' : 'Submit Assessment'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AssessmentTakingPage;
