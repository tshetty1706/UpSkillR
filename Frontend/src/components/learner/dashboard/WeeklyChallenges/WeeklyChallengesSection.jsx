import { useState, useEffect, useCallback, useRef } from 'react';
import { Megaphone, HelpCircle, Trophy, Calendar, Clock, Lock, Sparkles, Maximize2, X } from 'lucide-react';
import { API_BASE } from '../../../../config/api';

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
  const [showFullLeaderboard, setShowFullLeaderboard] = useState(false);
  const [leaderboardData, setLeaderboardData] = useState([]);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState('');
  const serverOffsetRef = useRef(0);

  const openFullLeaderboard = async () => {
    if (!contest?._id) return;
    setShowFullLeaderboard(true);
    setLbLoading(true);
    setLbError('');
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/learners/weekly-challenges/${contest._id}/leaderboard`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load leaderboard.');
      setLeaderboardData(data.leaderboard || []);
    } catch (err) {
      setLbError(err.message || 'Failed to load leaderboard.');
    } finally {
      setLbLoading(false);
    }
  };

  const fetchChallenge = useCallback(async () => {
    setError('');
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
      setContest(data.contest || null);
    } catch (err) {
      setError(err.message || 'Unable to load weekly challenges.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchChallenge();
  }, [fetchChallenge]);

  useEffect(() => {
    if (!contest || contest.status !== 'SCHEDULED' || !contest.startTime) {
      setRemainingMs(0);
      return;
    }
    const startMs = new Date(contest.startTime).getTime();
    const tick = () => {
      const serverNow = Date.now() + serverOffsetRef.current;
      const diff = startMs - serverNow;
      if (diff <= 0) {
        setRemainingMs(0);
        fetchChallenge();
      } else {
        setRemainingMs(diff);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [contest, fetchChallenge]);

  return (
    <section style={{ marginTop: '28px', width: '100%' }} aria-label="Weekly Challenges">
      <div style={{ marginBottom: '18px' }}>
        <h2 style={{ fontSize: '20px', fontWeight: 700, margin: 0 }}>Weekly Challenges</h2>
        <p style={{ margin: '4px 0 0', opacity: 0.75, fontSize: '13.5px' }}>
          Stay updated on upcoming competitions, test your knowledge, and compete with fellow learners to earn rewards.
        </p>
      </div>

      {error && (
        <div style={{ padding: '12px 16px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', color: '#f87171', marginBottom: '16px' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
          {[1, 2, 3].map((i) => (
            <div key={i} style={{ height: '210px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }} />
          ))}
        </div>
      ) : !contest ? (
        <div style={{ padding: '40px 24px', textAlign: 'center', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)' }}>
          <Trophy size={32} style={{ color: '#4ade80', margin: '0 auto 10px' }} />
          <h3 style={{ margin: '0 0 6px', fontSize: '16px' }}>No upcoming challenges right now.</h3>
          <p style={{ margin: 0, opacity: 0.7, fontSize: '13.5px' }}>
            Check back soon for the next UpSkillR competition.
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '18px' }}>
          {/* Card 1: Contest Announcement */}
          <div style={{ padding: '20px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#4ade80', textTransform: 'uppercase' }}>
                <Megaphone size={14} /> Contest Announcement
              </span>
              <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 600, background: contest.status === 'LIVE' ? 'rgba(34,197,94,0.18)' : 'rgba(245,158,11,0.14)', color: contest.status === 'LIVE' ? '#4ade80' : '#fbbf24' }}>
                {contest.status}
              </span>
            </div>
            <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700 }}>{contest.title}</h3>
            <p style={{ margin: 0, fontSize: '13.5px', opacity: 0.8, lineHeight: 1.5, flex: 1 }}>
              {contest.description}
            </p>
            <div style={{ fontSize: '12.5px', opacity: 0.75, display: 'flex', flexDirection: 'column', gap: '4px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
              <span><Calendar size={12} style={{ marginRight: '6px' }} />{contest.startTime ? new Date(contest.startTime).toLocaleString() : 'TBA'}</span>
              <span><Clock size={12} style={{ marginRight: '6px' }} />Duration: {contest.durationMinutes} min · {contest.category}</span>
            </div>
          </div>

          {/* Card 2: Contest Quiz */}
          <div style={{ padding: '20px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#4ade80', textTransform: 'uppercase' }}>
                <HelpCircle size={14} /> Contest Quiz
              </span>
              <span style={{ fontSize: '12px', opacity: 0.75 }}>{contest.status === 'LIVE' ? 'LIVE' : 'Scheduled'}</span>
            </div>
            <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700 }}>{contest.title}</h3>
            <div style={{ fontSize: '13px', opacity: 0.8 }}>
              {contest.questionCount} Questions · {contest.totalMarks} Marks · {contest.durationMinutes} Minutes
            </div>

            {contest.status === 'LIVE' ? (
              <button
                type="button"
                onClick={() => {
                  const targetPath = `/contest/${contest._id}`;
                  window.history.pushState({}, '', targetPath);
                  window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: targetPath } }));
                }}
                style={{
                  marginTop: 'auto',
                  minHeight: '42px',
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#0A4F25',
                  color: '#fff',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px'
                }}
              >
                <Sparkles size={15} />
                <span>Enter Contest</span>
              </button>
            ) : (
              <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ padding: '10px 12px', borderRadius: '10px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)' }}>
                  <div style={{ fontSize: '11px', opacity: 0.65, textTransform: 'uppercase' }}>Starts in</div>
                  <div style={{ fontSize: '20px', fontWeight: 700, color: '#4ade80', fontVariantNumeric: 'tabular-nums' }}>
                    {formatCountdown(remainingMs)}
                  </div>
                </div>
                <div style={{ fontSize: '12px', opacity: 0.7, display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <Lock size={12} />
                  <span>The quiz will be available when the competition begins.</span>
                </div>
              </div>
            )}
          </div>

          {/* Card 3: Leaderboard */}
          <div style={{ padding: '20px', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#4ade80', textTransform: 'uppercase' }}>
                <Trophy size={14} /> Leaderboard
              </span>
              <button
                type="button"
                onClick={() => {
                  if (!contest?._id) return;
                  const targetPath = `/contest/${contest._id}/leaderboard`;
                  window.history.pushState({}, '', targetPath);
                  window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: targetPath } }));
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '5px 10px', borderRadius: '8px', border: '1px solid rgba(34,197,94,0.35)', background: 'rgba(10,79,37,0.22)', color: '#4ade80', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                title="Expand full leaderboard"
              >
                <Maximize2 size={12} />
                <span>Expand</span>
              </button>
            </div>
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '16px 8px', gap: '10px' }}>
              <Trophy size={28} style={{ color: '#4ade80', opacity: 0.75 }} />
              {contest.myRank ? (
                <div>
                  <div style={{ fontSize: '12px', opacity: 0.7 }}>Your Current Rank</div>
                  <div style={{ fontSize: '26px', fontWeight: 700, color: '#4ade80' }}>#{contest.myRank}</div>
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '13.5px', opacity: 0.75 }}>
                  {contest.status === 'LIVE'
                    ? 'You have not attempted this contest yet.'
                    : 'Rankings will appear here once the competition begins.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {showFullLeaderboard && (
        <div
          style={{
            marginTop: '16px',
            background: '#070b09',
            color: '#f3f6f4',
            borderRadius: '14px',
            border: '1px solid rgba(255,255,255,0.1)',
            padding: '24px'
          }}
        >
          <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', gap: '16px', flexWrap: 'wrap' }}>
              <div>
                <span style={{ fontSize: '11.5px', color: '#4ade80', fontWeight: 700, textTransform: 'uppercase' }}>
                  Weekly Contest Leaderboard
                </span>
                <h2 style={{ margin: '4px 0 0', fontSize: '24px', fontWeight: 700 }}>{contest?.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowFullLeaderboard(false)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '40px', padding: '8px 16px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.16)', background: 'rgba(255,255,255,0.05)', color: '#f3f6f4', fontWeight: 600, cursor: 'pointer' }}
              >
                <X size={16} />
                <span>Close</span>
              </button>
            </div>

            {lbError && (
              <div style={{ padding: '12px 16px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', color: '#f87171', marginBottom: '16px' }}>
                {lbError}
              </div>
            )}

            {lbLoading ? (
              <div style={{ padding: '40px 0', opacity: 0.75 }}>Loading leaderboard...</div>
            ) : leaderboardData.length === 0 ? (
              <div style={{ padding: '48px 24px', textAlign: 'center', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)' }}>
                <Trophy size={32} style={{ color: '#4ade80', margin: '0 auto 10px' }} />
                <h3 style={{ margin: '0 0 6px' }}>No participants yet</h3>
                <p style={{ margin: 0, opacity: 0.7, fontSize: '13.5px' }}>
                  Rankings will appear here once learners submit the contest.
                </p>
              </div>
            ) : (
              <div style={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', background: 'rgba(10,79,37,0.22)' }}>
                      <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Quiz Name</th>
                      <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Rank</th>
                      <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Username</th>
                      <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Student Name</th>
                      <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Marks</th>
                      <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboardData.map((row) => (
                      <tr
                        key={`${row.rank}-${row.username}`}
                        style={{
                          borderBottom: '1px solid rgba(255,255,255,0.06)',
                          background: row.isCurrentUser ? 'rgba(34,197,94,0.12)' : 'transparent'
                        }}
                      >
                        <td style={{ padding: '14px 16px' }}>{row.quizName}</td>
                        <td style={{ padding: '14px 16px', fontWeight: 700, color: '#4ade80' }}>#{row.rank}</td>
                        <td style={{ padding: '14px 16px' }}>{row.username}</td>
                        <td style={{ padding: '14px 16px', fontWeight: row.isCurrentUser ? 700 : 400 }}>{row.studentName}</td>
                        <td style={{ padding: '14px 16px', fontWeight: 600 }}>{row.marks}</td>
                        <td style={{ padding: '14px 16px' }}>{Math.floor(row.timeTakenSeconds / 60)}m {row.timeTakenSeconds % 60}s</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
