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
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--background)', color: 'var(--text-primary)', padding: '32px' }}>
      <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <span style={{ fontSize: '11.5px', color: 'var(--brand-primary)', fontWeight: 700, textTransform: 'uppercase' }}>
              Weekly Contest Leaderboard
            </span>
            <h1 style={{ margin: '4px 0 0', fontSize: '24px', fontWeight: 700, color: 'var(--text-primary)' }}>{contestTitle}</h1>
          </div>
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleClose}
            style={{ minHeight: '40px', padding: '8px 16px' }}
          >
            <X size={16} />
            <span>Close</span>
          </button>
        </div>

        {error && (
          <div style={{ padding: '12px 16px', borderRadius: 'var(--radius-md)', backgroundColor: 'var(--color-error-bg)', border: '1px solid var(--color-error-border)', color: 'var(--color-error)', marginBottom: '16px' }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: '40px 0', color: 'var(--text-muted)' }}>Loading leaderboard...</div>
        ) : leaderboard.length === 0 ? (
          <div className="upskillr-surface-card" style={{ padding: '48px 24px', textAlign: 'center' }}>
            <Trophy size={32} style={{ color: 'var(--brand-primary)', margin: '0 auto 10px' }} />
            <h3 style={{ margin: '0 0 6px', color: 'var(--text-primary)' }}>No participants yet</h3>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '13.5px' }}>
              Rankings will appear here once learners submit the contest.
            </p>
          </div>
        ) : (
          <div className="upskillr-surface-card" style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', backgroundColor: 'var(--surface-muted)', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Rank</th>
                  <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Username</th>
                  <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Student Name</th>
                  <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Marks</th>
                  <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase' }}>Time</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row, idx) => (
                  <tr
                    key={row._id || `${row.rank}-${row.username}-${idx}`}
                    style={{
                      borderBottom: '1px solid var(--border-subtle)',
                      backgroundColor: row.isCurrentUser ? 'var(--brand-green-tint)' : 'transparent',
                      borderLeft: row.isCurrentUser ? '3px solid var(--brand-primary)' : '3px solid transparent'
                    }}
                  >
                    <td style={{ padding: '14px 16px', fontWeight: 700, color: 'var(--brand-primary)' }}>#{row.rank}</td>
                    <td style={{ padding: '14px 16px', color: 'var(--text-primary)' }}>{row.username}</td>
                    <td style={{ padding: '14px 16px', fontWeight: row.isCurrentUser ? 700 : 400, color: 'var(--text-primary)' }}>{row.studentName}</td>
                    <td style={{ padding: '14px 16px', fontWeight: 600, color: 'var(--text-primary)' }}>{row.marks}</td>
                    <td style={{ padding: '14px 16px', color: 'var(--text-secondary)' }}>{Math.floor(row.timeTakenSeconds / 60)}m {row.timeTakenSeconds % 60}s</td>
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
