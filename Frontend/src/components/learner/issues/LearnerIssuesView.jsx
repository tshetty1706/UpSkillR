import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, Trash2, Loader2 } from 'lucide-react';
import { API_BASE } from '../../../config/api';
import { emitSyncEvent, useSyncEvent } from '../../../utils/syncEvents';

const STEPS = ['Pending', 'In Progress', 'Completed'];

function StatusProgressBubbles({ status }) {
  const activeIdx = Math.max(0, STEPS.indexOf(status));

  return (
    <div style={{ display: 'flex', alignItems: 'center', minWidth: '240px' }} aria-label={`Status: ${status}`}>
      {STEPS.map((step, idx) => {
        const isReached = idx <= activeIdx;
        const isLineActive = idx < activeIdx;
        return (
          <div key={step} style={{ display: 'flex', alignItems: 'center', flex: idx < STEPS.length - 1 ? 1 : 'none' }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
              <span
                style={{
                  width: '14px',
                  height: '14px',
                  borderRadius: '50%',
                  backgroundColor: isReached ? '#22c55e' : 'rgba(255,255,255,0.12)',
                  border: `2px solid ${isReached ? '#0A4F25' : 'rgba(255,255,255,0.22)'}`,
                  boxShadow: isReached ? '0 0 0 2px rgba(34,197,94,0.25)' : 'none',
                  transition: 'all 0.2s ease'
                }}
              />
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: isReached ? 600 : 400,
                  color: isReached ? '#4ade80' : 'rgba(255,255,255,0.45)',
                  whiteSpace: 'nowrap'
                }}
              >
                {step}
              </span>
            </div>
            {idx < STEPS.length - 1 && (
              <div
                style={{
                  flex: 1,
                  height: '2px',
                  margin: '0 6px 16px',
                  backgroundColor: isLineActive ? '#22c55e' : 'rgba(255,255,255,0.14)',
                  transition: 'background-color 0.2s ease'
                }}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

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

  useSyncEvent('issues_updated', fetchIssues);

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
      emitSyncEvent('issues_updated');
    } catch (err) {
      setError(err.message || 'Failed to delete issue.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div style={{ width: '100%' }}>
      <div style={{ marginBottom: '24px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, margin: 0 }}>Issues Reported</h1>
        <p style={{ margin: '6px 0 0', opacity: 0.75, fontSize: '14px' }}>
          Track the progress of issues you reported to course instructors.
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
        <div style={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', background: 'rgba(10, 79, 37, 0.2)' }}>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85 }}>Issue Name</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85 }}>Course Name</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85 }}>Status</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => (
                <tr key={issue._id} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                  <td style={{ padding: '16px', verticalAlign: 'middle' }}>
                    <div style={{ fontWeight: 600 }}>
                      {issue.itemTitle || (issue.itemType === 'assessment' ? 'Assessment Issue' : 'Quiz Issue')}
                    </div>
                    <div style={{ fontSize: '12.5px', opacity: 0.7, marginTop: '3px', maxWidth: '340px' }}>
                      {issue.description}
                    </div>
                  </td>
                  <td style={{ padding: '16px', verticalAlign: 'middle', opacity: 0.9 }}>
                    {issue.courseId?.title || 'Course'}
                  </td>
                  <td style={{ padding: '16px', verticalAlign: 'middle' }}>
                    <StatusProgressBubbles status={issue.status} />
                  </td>
                  <td style={{ padding: '16px', verticalAlign: 'middle', textAlign: 'right' }}>
                    {issue.status === 'Completed' ? (
                      confirmDeleteId === issue._id ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                          <button
                            type="button"
                            disabled={deletingId === issue._id}
                            onClick={() => handleDelete(issue._id)}
                            style={{ padding: '6px 12px', borderRadius: '7px', border: 'none', background: '#dc2626', color: '#fff', fontSize: '12.5px', fontWeight: 600, cursor: 'pointer' }}
                          >
                            {deletingId === issue._id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            style={{ padding: '6px 10px', borderRadius: '7px', border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: 'inherit', fontSize: '12.5px', cursor: 'pointer' }}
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
                    ) : (
                      <span style={{ opacity: 0.4 }}>—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
