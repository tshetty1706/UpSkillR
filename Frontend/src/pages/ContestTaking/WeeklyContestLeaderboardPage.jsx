import { useState, useEffect } from 'react';
import { Trophy, X } from 'lucide-react';
import { API_BASE } from '../../config/api';
import './WeeklyContest.css';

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
    <div className="wc-lb-page">
      <div className="wc-lb-container">
        <div className="wc-lb-header">
          <div>
            <span style={{ fontSize: '11.5px', color: 'var(--brand-primary)', fontWeight: 700, textTransform: 'uppercase' }}>
              Weekly Contest Leaderboard
            </span>
            <h1 className="wc-lb-title">{contestTitle}</h1>
          </div>
          <button
            type="button"
            className="btn btn-outline wc-lb-close-btn"
            onClick={handleClose}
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
          <div className="upskillr-surface-card wc-lb-table-card">
            <table className="wc-lb-table">
              <thead>
                <tr className="wc-lb-thead-row">
                  <th className="wc-lb-th">Rank</th>
                  <th className="wc-lb-th">Username</th>
                  <th className="wc-lb-th">Student Name</th>
                  <th className="wc-lb-th">Marks</th>
                  <th className="wc-lb-th">Time</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row, idx) => (
                  <tr
                    key={row._id || `${row.rank}-${row.username}-${idx}`}
                    className={`wc-lb-row${row.isCurrentUser ? ' current-user' : ''}`}
                  >
                    <td className="wc-lb-td" data-label="Rank" style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>#{row.rank}</td>
                    <td className="wc-lb-td" data-label="Username">{row.username}</td>
                    <td className="wc-lb-td" data-label="Student Name" style={{ fontWeight: row.isCurrentUser ? 700 : 400 }}>{row.studentName}</td>
                    <td className="wc-lb-td" data-label="Marks" style={{ fontWeight: 600 }}>{row.marks}</td>
                    <td className="wc-lb-td" data-label="Time" style={{ color: 'var(--text-secondary)' }}>{Math.floor(row.timeTakenSeconds / 60)}m {row.timeTakenSeconds % 60}s</td>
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
