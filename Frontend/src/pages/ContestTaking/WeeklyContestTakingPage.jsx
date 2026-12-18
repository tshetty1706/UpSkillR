import { useState, useEffect, useCallback, useRef } from 'react';
import { Clock, ArrowLeft, ArrowRight, CheckCircle2, AlertTriangle, Trophy } from 'lucide-react';
import { API_BASE } from '../../config/api';
import { useExamMode } from '../../hooks/useExamMode';
import './WeeklyContest.css';

function formatTimer(ms) {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function WeeklyContestTakingPage({ contestId }) {
  const [contest, setContest] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [answers, setAnswers] = useState({});
  const [currentIdx, setCurrentIdx] = useState(0);
  const [examReady, setExamReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copyWarningMsg, setCopyWarningMsg] = useState('');
  const [result, setResult] = useState(null);
  const [remainingMs, setRemainingMs] = useState(null);

  const serverOffsetRef = useRef(0);
  const submittedRef = useRef(false);
  const copyLockRef = useRef(false);

  const getAuthHeaders = () => {
    const token = sessionStorage.getItem('upskillr_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const handleSubmitContest = useCallback(async (violationReason = null) => {
    if (submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/learners/weekly-challenges/${contestId}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({ answers, violationReason })
      });
      const data = await res.json();
      setResult({
        attempt: data.result || data.attempt,
        message: data.message || 'Contest submitted.'
      });
    } catch (err) {
      setResult({
        attempt: { totalScore: violationReason ? 0 : 0, maxScore: contest?.totalMarks || 0, percentage: 0, submittedDueToViolation: !!violationReason, violationReason },
        message: violationReason ? 'Contest automatically submitted with zero marks due to an examination violation.' : 'Contest submitted.'
      });
    } finally {
      setSubmitting(false);
    }
  }, [contestId, answers, contest]);

  const { requestFullscreen, exitFullscreenSafely, examProtectionProps } = useExamMode({
    isExamActive: examReady && !result && !submitting,
    onViolation: (reason) => handleSubmitContest(reason)
  });

  const handleCopyAttempt = useCallback(async (e) => {
    if (!examReady || result || submittedRef.current) return;
    e.preventDefault();
    if (copyLockRef.current) return;
    copyLockRef.current = true;
    setTimeout(() => { copyLockRef.current = false; }, 600);

    try {
      const res = await fetch(`${API_BASE}/learners/weekly-challenges/${contestId}/copy-warning`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.submitted) {
        submittedRef.current = true;
        await exitFullscreenSafely();
        setResult({
          attempt: data.result || data.attempt,
          message: data.message
        });
      } else if (data.warning) {
        setCopyWarningMsg(data.message);
      }
    } catch (err) {
      setCopyWarningMsg('Copying contest questions or content is not permitted.');
    }
  }, [examReady, result, contestId, exitFullscreenSafely]);

  const handleStartContest = async () => {
    setError('');
    setStarting(true);
    const fsOk = await requestFullscreen();
    if (!fsOk) {
      setStarting(false);
      setError('Fullscreen permission is required to start the contest. Please allow fullscreen and try again.');
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/learners/weekly-challenges/${contestId}/start`, {
        method: 'POST',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        await exitFullscreenSafely();
        throw new Error(data.message || 'Unable to start contest.');
      }
      if (data.serverTime) {
        serverOffsetRef.current = new Date(data.serverTime).getTime() - Date.now();
      }
      setContest(data.contest);
      setQuestions(data.questions || []);
      setExamReady(true);
    } catch (err) {
      setError(err.message || 'Unable to start contest.');
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    if (!examReady || result || !contest?.endTime) return;
    const endMs = new Date(contest.endTime).getTime();
    const tick = () => {
      const serverNow = Date.now() + serverOffsetRef.current;
      const diff = endMs - serverNow;
      if (diff <= 0) {
        setRemainingMs(0);
        handleSubmitContest(null);
      } else {
        setRemainingMs(diff);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [examReady, result, contest, handleSubmitContest]);

  if (result) {
    const isViolation = result.attempt?.submittedDueToViolation;
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--background)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <div className="upskillr-surface-card" style={{ maxWidth: '520px', width: '100%', padding: '32px', borderColor: isViolation ? 'var(--color-error-border)' : 'var(--stats-border)', textAlign: 'center' }}>
          <Trophy size={36} style={{ color: isViolation ? 'var(--color-error)' : 'var(--brand-primary)', margin: '0 auto 12px' }} />
          <h2 style={{ margin: '0 0 10px', color: 'var(--text-primary)' }}>{isViolation ? 'Contest Violation Submitted' : 'Contest Submitted!'}</h2>
          <p style={{ margin: '0 0 20px', color: 'var(--text-secondary)', fontSize: '14px', lineHeight: 1.5 }}>{result.message}</p>
          <div style={{ padding: '16px', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', marginBottom: '20px' }}>
            <div style={{ fontSize: '28px', fontWeight: 700, color: isViolation ? 'var(--color-error)' : 'var(--brand-primary)' }}>
              {result.attempt?.totalScore ?? 0} / {result.attempt?.maxScore ?? contest?.totalMarks ?? 0}
            </div>
            <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>{result.attempt?.percentage ?? 0}%</div>
          </div>
          <button
            type="button"
            className="upskillr-btn-primary"
            onClick={() => {
              exitFullscreenSafely();
              window.history.pushState({}, '', '/learner/dashboard');
              window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/learner/dashboard' } }));
            }}
            style={{ minHeight: '44px', padding: '10px 22px', fontWeight: 600, cursor: 'pointer' }}
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!examReady) {
    return (
      <div style={{ minHeight: '100vh', backgroundColor: 'var(--background)', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <div className="upskillr-surface-card" style={{ maxWidth: '560px', width: '100%', padding: '28px 32px', borderColor: 'var(--stats-border)', boxShadow: 'var(--shadow-lg)' }}>
          <h2 style={{ margin: '0 0 14px', color: 'var(--brand-primary)', fontSize: '20px', fontWeight: 700 }}>Weekly Contest Rules</h2>
          <ul style={{ marginBottom: '22px', paddingLeft: '20px', lineHeight: 1.75, fontSize: '14px', color: 'var(--text-secondary)' }}>
            <li>The contest runs in fullscreen mode.</li>
            <li>Switching tabs or minimizing the browser causes automatic submission with <strong>0 marks</strong>.</li>
            <li>Exiting fullscreen causes automatic submission with <strong>0 marks</strong>.</li>
            <li>Repeated copy attempts cause automatic submission with <strong>0 marks</strong>.</li>
            <li>Once a violation occurs, the attempt cannot be restarted.</li>
          </ul>
          {error && <p style={{ color: 'var(--color-error)', marginBottom: '14px', fontSize: '13.5px' }}>{error}</p>}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="upskillr-btn-primary"
              disabled={starting}
              onClick={handleStartContest}
              style={{ minHeight: '44px', padding: '10px 22px', cursor: 'pointer', fontWeight: 600 }}
            >
              {starting ? 'Starting...' : 'I Understand, Start Contest'}
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => window.history.back()}
              style={{ minHeight: '44px', padding: '10px 20px' }}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  const currentQ = questions[currentIdx];

  return (
    <div
      {...examProtectionProps}
      onCopy={handleCopyAttempt}
      onCut={handleCopyAttempt}
      className="wc-taking-page"
    >
      <header className="wc-taking-header">
        <div className="wc-taking-header-title-wrap">
          <span className="wc-taking-badge">UpSkillR Weekly Contest</span>
          <h1 className="wc-taking-title">{contest?.title}</h1>
        </div>
        <div className="wc-taking-controls">
          <div className="wc-taking-timer">
            <Clock size={16} />
            <span>{formatTimer(remainingMs)}</span>
          </div>
          <button
            type="button"
            className="upskillr-btn-primary wc-taking-submit-btn"
            disabled={submitting}
            onClick={async () => {
              await exitFullscreenSafely();
              await handleSubmitContest(null);
            }}
          >
            {submitting ? 'Submitting...' : 'Submit Contest'}
          </button>
        </div>
      </header>

      <main className="wc-taking-main">
        {currentQ && (
          <div className="upskillr-surface-card wc-question-card">
            <div className="wc-question-meta">
              <span>Question {currentIdx + 1} of {questions.length}</span>
              <span>{currentQ.marks} {currentQ.marks === 1 ? 'Mark' : 'Marks'}</span>
            </div>
            <h2 className="wc-question-text">{currentQ.questionText}</h2>
            <div className="wc-options-list">
              {(currentQ.options || []).map((opt, oIdx) => {
                const isSelected = answers[String(currentQ._id)] === oIdx;
                return (
                  <button
                    key={oIdx}
                    type="button"
                    onClick={() => setAnswers((prev) => ({ ...prev, [String(currentQ._id)]: oIdx }))}
                    className={`wc-option-btn${isSelected ? ' selected' : ''}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="wc-nav-row">
          <button
            type="button"
            className="btn btn-outline wc-nav-btn"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
          >
            <ArrowLeft size={15} /> Previous
          </button>
          <button
            type="button"
            className="upskillr-btn-primary wc-nav-btn"
            disabled={currentIdx >= questions.length - 1}
            onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
            style={{ cursor: currentIdx >= questions.length - 1 ? 'not-allowed' : 'pointer' }}
          >
            Next <ArrowRight size={15} />
          </button>
        </div>
      </main>

      {copyWarningMsg && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(9, 15, 19, 0.55)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 90 }}>
          <div className="upskillr-surface-card" style={{ maxWidth: '460px', width: '100%', padding: '24px', borderColor: 'var(--color-warning-border)', boxShadow: 'var(--shadow-lg)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-warning-text)', marginBottom: '10px' }}>
              <AlertTriangle size={20} />
              <h3 style={{ margin: 0, fontSize: '17px', color: 'var(--text-primary)' }}>Copying Restricted</h3>
            </div>
            <p style={{ margin: '0 0 18px', fontSize: '14px', lineHeight: 1.5, color: 'var(--text-secondary)' }}>{copyWarningMsg}</p>
            <button
              type="button"
              className="upskillr-btn-primary"
              onClick={() => setCopyWarningMsg('')}
              style={{ minHeight: '40px', padding: '8px 18px', fontWeight: 600, cursor: 'pointer' }}
            >
              I Understand
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
