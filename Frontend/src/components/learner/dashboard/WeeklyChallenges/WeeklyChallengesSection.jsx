import { useState, useEffect, useCallback, useRef } from 'react';
import { Megaphone, HelpCircle, Trophy, Calendar, Clock, Lock, Sparkles, Maximize2 } from 'lucide-react';
import { API_BASE } from '../../../../config/api';
import { StatusBadge } from '../../../common/StatusBadge/StatusBadge';
import './WeeklyChallengesSection.css';

function formatCountdown(ms) {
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

export function WeeklyChallengesSection() {
  const [contest, setContest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [remainingMs, setRemainingMs] = useState(0);
  const serverOffsetRef = useRef(0);

  const fetchChallenge = useCallback(async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/learners/weekly-challenge`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load weekly challenges.');

      if (data.serverTime) {
        serverOffsetRef.current = new Date(data.serverTime).getTime() - Date.now();
      }
      const nextContest =
        data.contest && (data.contest.status === 'LIVE' || data.contest.status === 'SCHEDULED')
          ? data.contest
          : null;
      setError('');
      setContest(nextContest);
    } catch (err) {
      setError(err.message || 'Unable to load weekly challenges.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialFetchId = setTimeout(() => {
      fetchChallenge();
    }, 0);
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
      clearTimeout(initialFetchId);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleRefresh);
      clearInterval(pollId);
    };
  }, [fetchChallenge]);

  useEffect(() => {
    if (!contest || contest.status !== 'SCHEDULED' || !contest.startTime) {
      const resetId = setTimeout(() => setRemainingMs(0), 0);
      return () => clearTimeout(resetId);
    }
    const startMs = new Date(contest.startTime).getTime();
    let lastSyncAt = 0;
    const tick = () => {
      const serverNow = Date.now() + serverOffsetRef.current;
      const diff = startMs - serverNow;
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
    const initialId = setTimeout(tick, 0);
    const id = setInterval(tick, 1000);
    return () => {
      clearTimeout(initialId);
      clearInterval(id);
    };
  }, [contest, fetchChallenge]);

  useEffect(() => {
    if (!contest || contest.status !== 'LIVE' || !contest.endTime) {
      return undefined;
    }
    const endMs = new Date(contest.endTime).getTime();
    if (!Number.isFinite(endMs)) {
      return undefined;
    }

    let lastExpirySyncAt = 0;
    const syncIfExpired = () => {
      const serverNow = Date.now() + serverOffsetRef.current;
      if (serverNow >= endMs && Date.now() - lastExpirySyncAt >= 2500) {
        lastExpirySyncAt = Date.now();
        fetchChallenge();
      }
    };

    const delayMs = endMs - (Date.now() + serverOffsetRef.current);
    const exactTimeoutId = delayMs <= 2147483000
      ? setTimeout(syncIfExpired, Math.max(0, delayMs + 200))
      : null;
    const intervalId = setInterval(syncIfExpired, 1000);

    return () => {
      if (exactTimeoutId !== null) clearTimeout(exactTimeoutId);
      clearInterval(intervalId);
    };
  }, [contest, fetchChallenge]);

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
              <button
                type="button"
                className="upskillr-btn-primary weekly-enter-btn"
                onClick={() => {
                  const targetPath = `/contest/${contest._id}`;
                  window.history.pushState({}, '', targetPath);
                  window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: targetPath } }));
                }}
              >
                <Sparkles size={15} />
                <span>Enter Contest</span>
              </button>
            ) : (
              <div className="weekly-scheduled-stack">
                <div className="weekly-countdown-box">
                  <div className="weekly-countdown-label">Starts in</div>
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
