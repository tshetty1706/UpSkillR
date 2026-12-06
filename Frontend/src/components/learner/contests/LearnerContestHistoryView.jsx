import { useState, useEffect } from 'react';
import { Trophy, Loader2 } from 'lucide-react';
import { API_BASE } from '../../../config/api';

export function LearnerContestHistoryView() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const fetchHistory = async () => {
      setLoading(true);
      setError('');
      try {
        const token = sessionStorage.getItem('upskillr_token');
        const res = await fetch(`${API_BASE}/learners/contest-history`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          credentials: 'include'
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load contest history.');
        if (active) setHistory(data.history || []);
      } catch (err) {
        if (active) setError(err.message || 'Failed to load contest history.');
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchHistory();
    return () => { active = false; };
  }, []);

  return (
    <div style={{ width: '100%' }}>
      <div style={{ marginBottom: '24px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0 }}>My Contest History</h1>
        <p style={{ margin: '6px 0 0', opacity: 0.75, fontSize: '14px' }}>
          Your personal results from completed Weekly Contests.
        </p>
      </div>

      {error && (
        <div style={{ padding: '12px 16px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.35)', color: '#f87171', marginBottom: '16px' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '32px 0', opacity: 0.8 }}>
          <Loader2 size={18} className="animate-spin" />
          <span>Loading contest history...</span>
        </div>
      ) : history.length === 0 ? (
        <div style={{ padding: '44px 24px', textAlign: 'center', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)' }}>
          <Trophy size={30} style={{ color: '#4ade80', margin: '0 auto 10px' }} />
          <p style={{ margin: 0, opacity: 0.8, fontSize: '14px' }}>
            No contest history yet. Participate in a Weekly Challenge to see your results here!
          </p>
        </div>
      ) : (
        <div style={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', background: 'rgba(10, 79, 37, 0.2)' }}>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Rank</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Contest / Quiz Name</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Marks</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Time Taken</th>
              </tr>
            </thead>
            <tbody>
              {history.map((row) => (
                <tr key={row.contestId} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: '14px 16px', fontWeight: 700, color: '#4ade80' }}>#{row.rank}</td>
                  <td style={{ padding: '14px 16px', fontWeight: 600 }}>{row.contestName}</td>
                  <td style={{ padding: '14px 16px' }}>{row.marks} / {row.totalMarks}</td>
                  <td style={{ padding: '14px 16px' }}>{Math.floor(row.timeTakenSeconds / 60)}m {row.timeTakenSeconds % 60}s</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
