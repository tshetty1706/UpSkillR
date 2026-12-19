import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, ExternalLink, Loader2 } from 'lucide-react';
import { API_BASE } from '../../../config/api';
import { emitSyncEvent, useSyncEvent } from '../../../utils/syncEvents';
import './InstructorIssuesView.css';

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
    <div className="instructor-issues-page">
      <div className="instructor-issues-header">
        <h1 className="instructor-issues-title">Issues</h1>
        <p className="instructor-issues-subtitle">
          Review and resolve learner-reported issues across your courses.
        </p>
      </div>

      {error && (
        <div className="instructor-issues-error">
          {error}
        </div>
      )}

      {loading ? (
        <div className="instructor-issues-loading">
          <Loader2 size={18} className="animate-spin" />
          <span>Loading issues...</span>
        </div>
      ) : issues.length === 0 ? (
        <div className="instructor-issues-empty">
          <AlertTriangle size={28} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
          <h3>No issues reported</h3>
          <p>
            Issues reported by learners in your courses will appear here.
          </p>
        </div>
      ) : (
        <div className="instructor-issues-table-wrap">
          <table className="instructor-issues-table">
            <thead>
              <tr>
                <th>Issue Name</th>
                <th>Course Name</th>
                <th>Progress</th>
                <th className="actions-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => {
                const courseId = issue.courseId?._id || issue.courseId;
                return (
                  <tr key={issue._id}>
                    <td>
                      <div className="instructor-issue-title">
                        {issue.itemTitle || (issue.itemType === 'assessment' ? 'Assessment Issue' : 'Quiz Issue')}
                      </div>
                      <div className="instructor-issue-desc">
                        {issue.description}
                      </div>
                    </td>
                    <td>
                      {issue.courseId?.title || 'Course'}
                    </td>
                    <td>
                      <select
                        className="instructor-issue-select"
                        value={issue.status}
                        disabled={updatingId === issue._id}
                        onChange={(e) => handleStatusChange(issue._id, e.target.value)}
                        aria-label={`Update progress for ${issue.itemTitle || 'issue'}`}
                      >
                        <option value="Pending">Pending</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Completed">Completed</option>
                      </select>
                    </td>
                    <td className="actions-col">
                      <button
                        type="button"
                        className="instructor-issue-view-btn"
                        onClick={() => handleViewCourse(courseId)}
                        disabled={!courseId}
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
