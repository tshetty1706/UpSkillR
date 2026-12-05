import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, Clock, Loader2 } from 'lucide-react';
import { API_BASE } from '../../../config/api';

const STATUS_STYLE = {
  Pending: { bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.35)', color: '#fbbf24' },
  'In Progress': { bg: 'rgba(59, 130, 246, 0.14)', border: 'rgba(59, 130, 246, 0.35)', color: '#60a5fa' },
  Completed: { bg: 'rgba(34, 197, 94, 0.14)', border: 'rgba(34, 197, 94, 0.35)', color: '#4ade80' }
};

export function InstructorIssuesView({ onIssuesRead }) {
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingId, setUpdatingId] = useState(null);

  const getAuthHeaders = () => {
    const token = sessionStorage.getItem('upskillr_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchAndMarkRead = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/issues/instructor`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load issues.');
      }
      setIssues(data.issues || []);

      // Mark unread issues as read when instructor opens the Issues page
      await fetch(`${API_BASE}/issues/instructor/mark-read`, {
        method: 'PATCH',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (onIssuesRead) onIssuesRead();
    } catch (err) {
      setError(err.message || 'Failed to load issues.');
    } finally {
      setLoading(false);
    }
  }, [onIssuesRead]);

  useEffect(() => {
    fetchAndMarkRead();
  }, [fetchAndMarkRead]);

  const handleStatusChange = async (issueId, newStatus) => {
    setUpdatingId(issueId);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/issues/instructor/${issueId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...getAuthHeaders()
        },
        credentials: 'include',
        body: JSON.stringify({ status: newStatus })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to update status.');
      }
      setIssues((prev) => prev.map((item) => (item._id === issueId ? data.issue : item)));
    } catch (err) {
      setError(err.message || 'Failed to update status.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1040px', margin: '0 auto' }}>
      <div style={{ marginBottom: '24px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0 }}>Issues</h1>
        <p style={{ margin: '6px 0 0', opacity: 0.75, fontSize: '14px' }}>
          Review and resolve learner-reported issues across your courses.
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
          <span>Loading issues...</span>
        </div>
      ) : issues.length === 0 ? (
        <div style={{ padding: '40px 24px', textAlign: 'center', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)' }}>
          <AlertTriangle size={28} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
          <h3 style={{ margin: '0 0 6px', fontSize: '16px' }}>No issues reported</h3>
          <p style={{ margin: 0, opacity: 0.7, fontSize: '13.5px' }}>
            Issues reported by learners in your courses will appear here.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {issues.map((issue) => {
            const st = STATUS_STYLE[issue.status] || STATUS_STYLE.Pending;
            return (
              <div
                key={issue._id}
                style={{
                  padding: '18px 20px',
                  borderRadius: '14px',
                  border: '1px solid rgba(255,255,255,0.1)',
                  background: 'rgba(255,255,255,0.02)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px'
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '15.5px', fontWeight: 600 }}>
                      {issue.itemTitle || (issue.itemType === 'assessment' ? 'Assessment Issue' : 'Quiz Issue')}
                    </div>
                    <div style={{ fontSize: '13px', opacity: 0.75, marginTop: '2px' }}>
                      Learner: {issue.learnerId?.fullName || 'Learner'} · Course: {issue.courseId?.title || 'Course'}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span
                      style={{
                        padding: '4px 12px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 600,
                        background: st.bg,
                        border: `1px solid ${st.border}`,
                        color: st.color
                      }}
                    >
                      {issue.status}
                    </span>
                    <select
                      value={issue.status}
                      disabled={updatingId === issue._id}
                      onChange={(e) => handleStatusChange(issue._id, e.target.value)}
                      aria-label={`Update status for ${issue.itemTitle || 'issue'}`}
                      style={{
                        padding: '6px 10px',
                        borderRadius: '8px',
                        border: '1px solid rgba(255,255,255,0.15)',
                        background: '#0d1411',
                        color: '#f3f6f4',
                        fontSize: '13px',
                        cursor: 'pointer'
                      }}
                    >
                      <option value="Pending">Pending</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Completed">Completed</option>
                    </select>
                  </div>
                </div>

                <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.5 }}>{issue.description}</p>

                <div style={{ fontSize: '12.5px', opacity: 0.65, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <Clock size={13} />
                  Reported {new Date(issue.createdAt).toLocaleString()}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
