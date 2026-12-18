import { useState, useEffect, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Megaphone, HelpCircle, Trophy, Calendar, Clock, Lock, Sparkles, Maximize2 } from 'lucide-react';
import { API_BASE } from '../../../../config/api';
import { StatusBadge } from '../../../common/StatusBadge/StatusBadge';
import './WeeklyChallengesSection.css';

export function resolveContestEndMs(contest) {
  if (!contest) return null;
  if (contest.endTime) {
    const parsedEnd = new Date(contest.endTime).getTime();
    if (Number.isFinite(parsedEnd)) return parsedEnd;
  }
  if (contest.startTime && Number(contest.durationMinutes) > 0) {
    const parsedStart = new Date(contest.startTime).getTime();
    if (Number.isFinite(parsedStart)) {
      return parsedStart + Number(contest.durationMinutes) * 60 * 1000;
    }
  }
  return null;
}

export function formatCountdown(ms) {
  if (ms <= 0) return '00:00:00';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return days > 0
    ? `${days}d ${pad(hrs)}:${pad(mins)}:${pad(secs)}`
    : `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function formatLiveRemainingTime(ms) {
  const safeMs = Math.max(0, Number(ms) || 0);
  const totalSec = Math.floor(safeMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (days > 0) {
    return `${pad(days)} Days : ${pad(hrs)} Hours : ${pad(mins)} Minutes : ${pad(secs)} Seconds`;
  }
  return `${pad(hrs)} Hours : ${pad(mins)} Minutes : ${pad(secs)} Seconds`;
}

export function WeeklyChallengesSection() {
  const queryClient = useQueryClient();
  const [contest, setContest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [remainingMs, setRemainingMs] = useState(0);
  const serverOffsetRef = useRef(0);

  const applyChallengeData = useCallback((data) => {
    const serverNowMs = data?.serverTime ? new Date(data.serverTime).getTime() : Date.now();
    if (Number.isFinite(serverNowMs)) {
      serverOffsetRef.current = serverNowMs - Date.now();
    }

    const nextContest =
      data?.contest && (data.contest.status === 'LIVE' || data.contest.status === 'SCHEDULED')
        ? data.contest
        : null;

    if (nextContest?.status === 'SCHEDULED' && nextContest.startTime) {
      const startMs = new Date(nextContest.startTime).getTime();
      setRemainingMs(Number.isFinite(startMs) ? Math.max(0, startMs - serverNowMs) : 0);
    } else if (nextContest?.status === 'LIVE') {
      const endMs = resolveContestEndMs(nextContest);
      setRemainingMs(endMs ? Math.max(0, endMs - serverNowMs) : 0);
    } else {
      setRemainingMs(0);
    }

    setError('');
    setContest(nextContest);
    setLoading(false);
  }, []);

  const fetchChallenge = useCallback(async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/learners/weekly-challenge`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load weekly challenges.');

      queryClient.setQueryData(['learner', 'weeklyChallenge'], data);
      applyChallengeData(data);
    } catch (err) {
      setError(err.message || 'Unable to load weekly challenges.');
      setLoading(false);
    }
  }, [applyChallengeData, queryClient]);

  useEffect(() => {
    const cachedChallenge = queryClient.getQueryData(['learner', 'weeklyChallenge']);
    const challengeState = queryClient.getQueryState(['learner', 'weeklyChallenge']);
    let initialFetchId = null;

    if (cachedChallenge && challengeState?.dataUpdatedAt && Date.now() - challengeState.dataUpdatedAt < 25000) {
      applyChallengeData(cachedChallenge);
    } else {
      initialFetchId = setTimeout(() => {
        fetchChallenge();
      }, 0);
    }

    const handleRefresh = () => {
      if (document.visibilityState === 'visible') {
        fetchChallenge();
      }
    };
    const handleFocus = () => fetchChallenge();
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleRefresh);
    const pollId = setInterval(() => {
      if (!document.hidden) {
        fetchChallenge();
      }
    }, 30000);
    return () => {
      if (initialFetchId) clearTimeout(initialFetchId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleRefresh);
      clearInterval(pollId);
    };
  }, [fetchChallenge, applyChallengeData, queryClient]);

  // Authoritative 1-second timer for whichever single state is active (SCHEDULED -> startTime, LIVE -> endTime)
  useEffect(() => {
    if (!contest || (contest.status !== 'SCHEDULED' && contest.status !== 'LIVE')) {
      setRemainingMs(0);
      return undefined;
    }

    const targetMs = contest.status === 'LIVE'
      ? resolveContestEndMs(contest)
      : (contest.startTime ? new Date(contest.startTime).getTime() : null);

    if (!Number.isFinite(targetMs)) {
      setRemainingMs(0);
      return undefined;
    }

    let lastSyncAt = 0;
    const tick = () => {
      const serverNow = Date.now() + serverOffsetRef.current;
      const diff = targetMs - serverNow;
      if (diff <= 0) {
        setRemainingMs(0);
        if (Date.now() - lastSyncAt >= 2500) {
          lastSyncAt = Date.now();
          fetchChallenge();
        }
      } else {
        setRemainingMs(diff);
      }
    };

    const initialTickId = setTimeout(tick, 0);
    const initialDelay = targetMs - (Date.now() + serverOffsetRef.current);
    const boundaryTimeoutId = initialDelay > 0 && initialDelay <= 2147483000
      ? setTimeout(() => {
          lastSyncAt = Date.now();
          setRemainingMs(0);
          fetchChallenge();
        }, initialDelay + 150)
      : null;

    const intervalId = setInterval(tick, 1000);
    return () => {
      clearTimeout(initialTickId);
      if (boundaryTimeoutId !== null) clearTimeout(boundaryTimeoutId);
      clearInterval(intervalId);
    };
  }, [contest, fetchChallenge]);

  const liveEndMs = contest?.status === 'LIVE' ? resolveContestEndMs(contest) : null;
  const isLiveExpired = Boolean(contest?.status === 'LIVE' && liveEndMs && remainingMs <= 0);
  const isEndingSoon = Boolean(contest?.status === 'LIVE' && remainingMs > 0 && remainingMs <= 5 * 60 * 1000);

  return (
    <section className="weekly-challenges-section" aria-label="Weekly Challenges">
      <div className="weekly-challenges-header">
        <h2 className="weekly-challenges-title">Weekly Challenges</h2>
        <p className="weekly-challenges-subtitle">
          Stay updated on upcoming competitions, test your knowledge, and compete with fellow learners to earn rewards.
        </p>
      </div>

      {error && (
        <div className="weekly-challenges-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="weekly-challenges-grid">
          {[1, 2, 3].map((i) => (
            <div key={i} className="weekly-challenge-skeleton" />
          ))}
        </div>
      ) : !contest ? (
        <div className="upskillr-surface-card weekly-challenge-empty">
          <Trophy size={32} className="weekly-trophy-icon-centered" />
          <h3 className="weekly-challenge-empty-title">No upcoming challenges right now.</h3>
          <p className="weekly-challenge-empty-desc">
            Check back soon for the next UpSkillR competition.
          </p>
        </div>
      ) : (
        <div className="weekly-challenges-grid">
          {/* Card 1: Contest Announcement */}
          <div className="upskillr-surface-card weekly-challenge-card">
            <div className="weekly-card-header-row">
              <span className="weekly-card-eyebrow">
                <Megaphone size={14} /> Contest Announcement
              </span>
              <StatusBadge status={contest.status} label={contest.status} size="sm" />
            </div>
            <h3 className="weekly-card-title">{contest.title}</h3>
            <p className="weekly-card-desc">
              {contest.description}
            </p>
            <div className="weekly-card-footer-meta">
              <span className="weekly-card-meta-line"><Calendar size={12} />{contest.startTime ? new Date(contest.startTime).toLocaleString() : 'TBA'}</span>
              <span className="weekly-card-meta-line"><Clock size={12} />Duration: {contest.durationMinutes} min · {contest.category}</span>
            </div>
          </div>

          {/* Card 2: Contest Quiz */}
          <div className="upskillr-surface-card weekly-challenge-card">
            <div className="weekly-card-header-row">
              <span className="weekly-card-eyebrow">
                <HelpCircle size={14} /> Contest Quiz
              </span>
              <StatusBadge status={contest.status} size="sm" />
            </div>
            <h3 className="weekly-card-title">{contest.title}</h3>
            <div className="weekly-card-quiz-meta">
              {contest.questionCount} Questions · {contest.totalMarks} Marks · {contest.durationMinutes} Minutes
            </div>

            {contest.status === 'LIVE' ? (
              <div className="weekly-scheduled-stack">
                {liveEndMs && (
                  <div
                    className={`weekly-live-countdown-box${isEndingSoon ? ' is-urgent' : ''}`}
                    role="timer"
                    aria-live="off"
                  >
                    <div className="weekly-live-countdown-header">
                      <span className="weekly-live-dot" aria-hidden="true" />
                      <span className="weekly-live-countdown-label">Time Remaining</span>
                    </div>
                    <div className="weekly-live-countdown-value">
                      {formatLiveRemainingTime(remainingMs)}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className="upskillr-btn-primary weekly-enter-btn"
                  disabled={isLiveExpired}
                  onClick={() => {
                    if (isLiveExpired) return;
                    const targetPath = `/contest/${contest._id}`;
                    window.history.pushState({}, '', targetPath);
                    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: targetPath } }));
                  }}
                >
                  <Sparkles size={15} />
                  <span>{isLiveExpired ? 'Contest Ended' : 'Enter Contest'}</span>
                </button>
              </div>
            ) : (
              <div className="weekly-scheduled-stack">
                <div className="weekly-countdown-box">
                  <div className="weekly-countdown-label">Starts In</div>
                  <div className="weekly-countdown-value">
                    {formatCountdown(remainingMs)}
                  </div>
                </div>
                <div className="weekly-locked-note">
                  <Lock size={12} />
                  <span>The quiz will be available when the competition begins.</span>
                </div>
              </div>
            )}
          </div>

          {/* Card 3: Leaderboard */}
          <div className="upskillr-surface-card weekly-challenge-card">
            <div className="weekly-card-header-row">
              <span className="weekly-card-eyebrow">
                <Trophy size={14} /> Leaderboard
              </span>
              <button
                type="button"
                className="upskillr-btn-outline-emerald weekly-expand-btn"
                onClick={() => {
                  if (!contest?._id) return;
                  const targetPath = `/contest/${contest._id}/leaderboard`;
                  window.history.pushState({}, '', targetPath);
                  window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: targetPath } }));
                }}
                title="Expand full leaderboard"
              >
                <Maximize2 size={12} />
                <span>Expand</span>
              </button>
            </div>
            <div className="weekly-leaderboard-body">
              <Trophy size={28} className="weekly-trophy-icon" />
              {contest.myRank ? (
                <div>
                  <div className="weekly-rank-label">Your Current Rank</div>
                  <div className="weekly-rank-value">#{contest.myRank}</div>
                </div>
              ) : (
                <p className="weekly-lb-empty-text">
                  {contest.status === 'LIVE'
                    ? 'You have not attempted this contest yet.'
                    : 'Rankings will appear here once the competition begins.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
