import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, ExternalLink, Loader2 } from 'lucide-react';
import { API_BASE } from '../../../config/api';
import { emitSyncEvent, useSyncEvent } from '../../../utils/syncEvents';

const STATUS_PRIORITY = {
  Pending: 0,
  'In Progress': 1,
  Completed: 2
};

function sortInstructorIssues(list) {
  return [...list].sort((a, b) => {
    const pA = STATUS_PRIORITY[a.status] ?? 99;
    const pB = STATUS_PRIORITY[b.status] ?? 99;
    if (pA !== pB) return pA - pB;
    const tA = new Date(a.createdAt).getTime();
    const tB = new Date(b.createdAt).getTime();
    if (a.status === 'Completed') return tA - tB;
    return tB - tA;
  });
}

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
      setIssues(sortInstructorIssues(data.issues || []));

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

  useSyncEvent('issues_updated', fetchAndMarkRead);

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
      setIssues((prev) =>
        sortInstructorIssues(prev.map((item) => (item._id === issueId ? data.issue : item)))
      );
      emitSyncEvent('issues_updated');
    } catch (err) {
      setError(err.message || 'Failed to update status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleViewCourse = (courseId) => {
    if (!courseId) return;
    const targetPath = `/instructor/courses/${courseId}/workspace`;
    window.history.pushState({}, '', targetPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div style={{ width: '100%' }}>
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
        <div style={{ borderRadius: '14px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '14px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', background: 'rgba(10, 79, 37, 0.2)' }}>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85 }}>Issue Name</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85 }}>Course Name</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85 }}>Progress</th>
                <th style={{ padding: '14px 16px', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.06em', opacity: 0.85, textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => {
                const courseId = issue.courseId?._id || issue.courseId;
                return (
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
                      <select
                        value={issue.status}
                        disabled={updatingId === issue._id}
                        onChange={(e) => handleStatusChange(issue._id, e.target.value)}
                        aria-label={`Update progress for ${issue.itemTitle || 'issue'}`}
                        style={{
                          padding: '7px 12px',
                          borderRadius: '8px',
                          border: '1px solid rgba(255,255,255,0.15)',
                          background: '#0d1411',
                          color: '#f3f6f4',
                          fontSize: '13px',
                          cursor: updatingId === issue._id ? 'not-allowed' : 'pointer'
                        }}
                      >
                        <option value="Pending">Pending</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Completed">Completed</option>
                      </select>
                    </td>
                    <td style={{ padding: '16px', verticalAlign: 'middle', textAlign: 'right' }}>
                      <button
                        type="button"
                        onClick={() => handleViewCourse(courseId)}
                        disabled={!courseId}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          padding: '7px 14px',
                          borderRadius: '8px',
                          border: 'none',
                          background: '#0A4F25',
                          color: '#fff',
                          fontSize: '12.5px',
                          fontWeight: 600,
                          cursor: courseId ? 'pointer' : 'not-allowed'
                        }}
                      >
                        <span>View Course</span>
                        <ExternalLink size={13} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
