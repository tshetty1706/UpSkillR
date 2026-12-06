import { useState, useEffect, useCallback, useRef } from 'react';
import { Clock, ArrowLeft, ArrowRight, CheckCircle2, AlertTriangle, Trophy } from 'lucide-react';
import { API_BASE } from '../../config/api';
import { useExamMode } from '../../hooks/useExamMode';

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
      <div style={{ minHeight: '100vh', background: '#070b09', color: '#f3f6f4', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <div style={{ maxWidth: '520px', width: '100%', padding: '32px', borderRadius: '16px', background: '#0c1410', border: `1px solid ${isViolation ? 'rgba(239,68,68,0.4)' : 'rgba(34,197,94,0.35)'}`, textAlign: 'center' }}>
          <Trophy size={36} style={{ color: isViolation ? '#f87171' : '#4ade80', margin: '0 auto 12px' }} />
          <h2 style={{ margin: '0 0 10px' }}>{isViolation ? 'Contest Violation Submitted' : 'Contest Submitted!'}</h2>
          <p style={{ margin: '0 0 20px', opacity: 0.8, fontSize: '14px', lineHeight: 1.5 }}>{result.message}</p>
          <div style={{ padding: '16px', borderRadius: '12px', background: 'rgba(255,255,255,0.04)', marginBottom: '20px' }}>
            <div style={{ fontSize: '28px', fontWeight: 700, color: isViolation ? '#f87171' : '#4ade80' }}>
              {result.attempt?.totalScore ?? 0} / {result.attempt?.maxScore ?? contest?.totalMarks ?? 0}
            </div>
            <div style={{ fontSize: '13px', opacity: 0.7 }}>{result.attempt?.percentage ?? 0}%</div>
          </div>
          <button
            type="button"
            onClick={() => {
              exitFullscreenSafely();
              window.history.pushState({}, '', '/learner/dashboard');
              window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/learner/dashboard' } }));
            }}
            style={{ minHeight: '44px', padding: '10px 22px', borderRadius: '10px', border: 'none', background: '#0A4F25', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (!examReady) {
    return (
      <div style={{ minHeight: '100vh', background: '#070b09', color: '#f3f6f4', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        <div style={{ maxWidth: '560px', width: '100%', padding: '28px 32px', borderRadius: '16px', background: '#0c1410', border: '1px solid rgba(34,197,94,0.32)', boxShadow: '0 20px 50px rgba(0,0,0,0.55)' }}>
          <h2 style={{ margin: '0 0 14px', color: '#4ade80', fontSize: '20px', fontWeight: 700 }}>Weekly Contest Rules</h2>
          <ul style={{ marginBottom: '22px', paddingLeft: '20px', lineHeight: 1.75, fontSize: '14px', color: '#d7e0db' }}>
            <li>The contest runs in fullscreen mode.</li>
            <li>Switching tabs or minimizing the browser causes automatic submission with <strong>0 marks</strong>.</li>
            <li>Exiting fullscreen causes automatic submission with <strong>0 marks</strong>.</li>
            <li>Repeated copy attempts cause automatic submission with <strong>0 marks</strong>.</li>
            <li>Once a violation occurs, the attempt cannot be restarted.</li>
          </ul>
          {error && <p style={{ color: '#f87171', marginBottom: '14px', fontSize: '13.5px' }}>{error}</p>}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={starting}
              onClick={handleStartContest}
              style={{ backgroundColor: '#0A4F25', color: '#fff', minHeight: '44px', padding: '10px 22px', borderRadius: '10px', border: '1px solid rgba(34,197,94,0.45)', cursor: 'pointer', fontWeight: 600 }}
            >
              {starting ? 'Starting...' : 'I Understand, Start Contest'}
            </button>
            <button
              type="button"
              onClick={() => window.history.back()}
              style={{ minHeight: '44px', padding: '10px 20px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.18)', background: 'rgba(255,255,255,0.04)', color: '#e2e8e4', cursor: 'pointer' }}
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
      style={{ minHeight: '100vh', background: '#070b09', color: '#f3f6f4', display: 'flex', flexDirection: 'column', userSelect: 'none' }}
    >
      <header style={{ padding: '16px 28px', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#0b110e' }}>
        <div>
          <span style={{ fontSize: '11px', color: '#4ade80', fontWeight: 700, textTransform: 'uppercase' }}>UpSkillR Weekly Contest</span>
          <h1 style={{ margin: '2px 0 0', fontSize: '18px', fontWeight: 700 }}>{contest?.title}</h1>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '8px 14px', borderRadius: '10px', background: 'rgba(10,79,37,0.25)', border: '1px solid rgba(34,197,94,0.35)', color: '#4ade80', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
            <Clock size={16} />
            <span>{formatTimer(remainingMs)}</span>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={async () => {
              await exitFullscreenSafely();
              await handleSubmitContest(null);
            }}
            style={{ minHeight: '40px', padding: '8px 18px', borderRadius: '10px', border: 'none', background: '#0A4F25', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
          >
            {submitting ? 'Submitting...' : 'Submit Contest'}
          </button>
        </div>
      </header>

      <main style={{ flex: 1, maxWidth: '860px', width: '100%', margin: '0 auto', padding: '32px 24px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
        {currentQ && (
          <div style={{ padding: '28px', borderRadius: '16px', background: '#0d1411', border: '1px solid rgba(255,255,255,0.08)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px', fontSize: '13px', opacity: 0.75 }}>
              <span>Question {currentIdx + 1} of {questions.length}</span>
              <span>{currentQ.marks} {currentQ.marks === 1 ? 'Mark' : 'Marks'}</span>
            </div>
            <h2 style={{ margin: '0 0 20px', fontSize: '18px', lineHeight: 1.5 }}>{currentQ.questionText}</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {(currentQ.options || []).map((opt, oIdx) => {
                const isSelected = answers[String(currentQ._id)] === oIdx;
                return (
                  <button
                    key={oIdx}
                    type="button"
                    onClick={() => setAnswers((prev) => ({ ...prev, [String(currentQ._id)]: oIdx }))}
                    style={{
                      textAlign: 'left',
                      padding: '14px 16px',
                      borderRadius: '10px',
                      border: `1px solid ${isSelected ? '#22c55e' : 'rgba(255,255,255,0.1)'}`,
                      background: isSelected ? 'rgba(34,197,94,0.14)' : 'rgba(255,255,255,0.02)',
                      color: '#f3f6f4',
                      fontSize: '14.5px',
                      cursor: 'pointer'
                    }}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button
            type="button"
            disabled={currentIdx === 0}
            onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '40px', padding: '8px 16px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.14)', background: 'transparent', color: '#e2e8e4', cursor: currentIdx === 0 ? 'not-allowed' : 'pointer' }}
          >
            <ArrowLeft size={15} /> Previous
          </button>
          <button
            type="button"
            disabled={currentIdx >= questions.length - 1}
            onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '40px', padding: '8px 16px', borderRadius: '8px', border: 'none', background: '#0A4F25', color: '#fff', cursor: currentIdx >= questions.length - 1 ? 'not-allowed' : 'pointer' }}
          >
            Next <ArrowRight size={15} />
          </button>
        </div>
      </main>

      {copyWarningMsg && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', zIndex: 90 }}>
          <div style={{ maxWidth: '460px', width: '100%', padding: '24px', borderRadius: '14px', background: '#0c1410', border: '1px solid rgba(245,158,11,0.5)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: '#fbbf24', marginBottom: '10px' }}>
              <AlertTriangle size={20} />
              <h3 style={{ margin: 0, fontSize: '17px' }}>Copying Restricted</h3>
            </div>
            <p style={{ margin: '0 0 18px', fontSize: '14px', lineHeight: 1.5, color: '#d7e0db' }}>{copyWarningMsg}</p>
            <button
              type="button"
              onClick={() => setCopyWarningMsg('')}
              style={{ minHeight: '40px', padding: '8px 18px', borderRadius: '8px', border: 'none', background: '#0A4F25', color: '#fff', fontWeight: 600, cursor: 'pointer' }}
            >
              I Understand
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
