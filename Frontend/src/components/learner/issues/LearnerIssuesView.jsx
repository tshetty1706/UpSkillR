import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, Trash2, Clock, CheckCircle2, Loader2 } from 'lucide-react';
import { API_BASE } from '../../../config/api';

const STATUS_STYLE = {
  Pending: { bg: 'rgba(245, 158, 11, 0.14)', border: 'rgba(245, 158, 11, 0.35)', color: '#fbbf24' },
  'In Progress': { bg: 'rgba(59, 130, 246, 0.14)', border: 'rgba(59, 130, 246, 0.35)', color: '#60a5fa' },
  Completed: { bg: 'rgba(34, 197, 94, 0.14)', border: 'rgba(34, 197, 94, 0.35)', color: '#4ade80' }
};

export function LearnerIssuesView() {
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const getAuthHeaders = () => {
    const token = sessionStorage.getItem('upskillr_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchIssues = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/issues/learner`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to load reported issues.');
      }
      setIssues(data.issues || []);
    } catch (err) {
      setError(err.message || 'Failed to load reported issues.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchIssues();
  }, [fetchIssues]);

  const handleDelete = async (issueId) => {
    setDeletingId(issueId);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/issues/learner/${issueId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to delete issue.');
      }
      setIssues((prev) => prev.filter((item) => item._id !== issueId));
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err.message || 'Failed to delete issue.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div style={{ padding: '24px', maxWidth: '1000px', margin: '0 auto' }}>
      <div style={{ marginBottom: '24px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0 }}>Issues Reported</h1>
        <p style={{ margin: '6px 0 0', opacity: 0.75, fontSize: '14px' }}>
          Track the status of issues you reported to course instructors.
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
          <span>Loading reported issues...</span>
        </div>
      ) : issues.length === 0 ? (
        <div style={{ padding: '40px 24px', textAlign: 'center', borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)' }}>
          <AlertTriangle size={28} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
          <h3 style={{ margin: '0 0 6px', fontSize: '16px' }}>No issues reported yet</h3>
          <p style={{ margin: 0, opacity: 0.7, fontSize: '13.5px' }}>
            Issues you report from quizzes or assessments will appear here.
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
                      Course: {issue.courseId?.title || 'Course'}
                      {issue.instructorId?.fullName ? ` · Instructor: ${issue.instructorId.fullName}` : ''}
                    </div>
                  </div>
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
                </div>

                <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.5 }}>{issue.description}</p>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap', paddingTop: '6px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                  <span style={{ fontSize: '12.5px', opacity: 0.65, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <Clock size={13} />
                    Reported {new Date(issue.createdAt).toLocaleString()}
                  </span>

                  {issue.status === 'Completed' && (
                    confirmDeleteId === issue._id ? (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '12.5px', color: '#f87171' }}>Delete permanently?</span>
                        <button
                          type="button"
                          disabled={deletingId === issue._id}
                          onClick={() => handleDelete(issue._id)}
                          style={{ padding: '5px 12px', borderRadius: '7px', border: 'none', background: '#dc2626', color: '#fff', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                        >
                          {deletingId === issue._id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          style={{ padding: '5px 10px', borderRadius: '7px', border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: 'inherit', fontSize: '12.5px', cursor: 'pointer' }}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(issue._id)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 12px', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.35)', background: 'rgba(239,68,68,0.1)', color: '#f87171', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                      >
                        <Trash2 size={14} />
                        Delete
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
