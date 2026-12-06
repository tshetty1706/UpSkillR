import { useState, useEffect } from 'react';
import { Trophy, X } from 'lucide-react';
import { API_BASE } from '../../config/api';

export function WeeklyContestLeaderboardPage({ contestId }) {
  const [contestTitle, setContestTitle] = useState('');
  const [leaderboard, setLeaderboard] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const fetchLeaderboard = async () => {
      setLoading(true);
      setError('');
      try {
        const token = sessionStorage.getItem('upskillr_token');
        const res = await fetch(`${API_BASE}/learners/weekly-challenges/${contestId}/leaderboard`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: 'include'
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load leaderboard.');
        if (active) {
          setContestTitle(data.contestTitle || 'Weekly Contest');
          setLeaderboard(data.leaderboard || []);
        }
      } catch (err) {
        if (active) setError(err.message || 'Failed to load leaderboard.');
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchLeaderboard();
    return () => { active = false; };
  }, [contestId]);

  const handleClose = () => {
    window.history.pushState({}, '', '/learner/dashboard');
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/learner/dashboard' } }));
  };

  return (
    <div style={{ minHeight: '100vh', background: '#070b09', color: '#f3f6f4', padding: '32px' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <span style={{ fontSize: '11.5px', color: '#4ade80', fontWeight: 700, textTransform: 'uppercase' }}>
              Weekly Contest Leaderboard
            </span>
            <h1 style={{ margin: '4px 0 0', fontSize: '24px', fontWeight: 700 }}>{contestTitle}</h1>
          </div>
          <button
            type="button"
            onClick={handleClose}
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '40px', padding: '8px 16px', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.16)', background: 'rgba(255,255,255,0.05)', color: '#f3f6f4', fontWeight: 600, cursor: 'pointer' }}
          >
            <X size={16} />
            <span>Close</span>
          </button>
        </div>

        {error && (
          <div style={{ padding: '12px 16px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', color: '#f87171', marginBottom: '16px' }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: '40px 0', opacity: 0.75 }}>Loading leaderboard...</div>
        ) : leaderboard.length === 0 ? (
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
                {leaderboard.map((row) => (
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
  );
}
