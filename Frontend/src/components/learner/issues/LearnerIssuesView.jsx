import { useState, useEffect, useCallback } from 'react';
import { AlertTriangle, Trash2, Loader2 } from 'lucide-react';
import { API_BASE } from '../../../config/api';
import { emitSyncEvent, useSyncEvent } from '../../../utils/syncEvents';
import './LearnerIssuesView.css';

const STEPS = ['Pending', 'In Progress', 'Completed'];

function StatusProgressBubbles({ status }) {
  const activeIdx = Math.max(0, STEPS.indexOf(status));

  return (
    <div className="issue-status-bubbles" aria-label={`Status: ${status}`}>
      {STEPS.map((step, idx) => {
        const isReached = idx <= activeIdx;
        const isLineActive = idx < activeIdx;
        return (
          <div key={step} style={{ display: 'flex', alignItems: 'center', flex: idx < STEPS.length - 1 ? 1 : 'none' }}>
            <div className="issue-step-node">
              <span className={`issue-step-dot ${isReached ? 'reached' : ''}`} />
              <span className={`issue-step-label ${isReached ? 'reached' : ''}`}>
                {step}
              </span>
            </div>
            {idx < STEPS.length - 1 && (
              <div className={`issue-step-connector ${isLineActive ? 'active' : ''}`} />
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
    <div className="learner-issues-page">
      <div className="learner-issues-header">
        <h1 className="learner-issues-title">Issues Reported</h1>
        <p className="learner-issues-subtitle">
          Track the progress of issues you reported to course instructors.
        </p>
      </div>

      {error && (
        <div className="learner-issues-error" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="learner-issues-loading" role="status">
          <Loader2 size={18} className="animate-spin" />
          <span>Loading reported issues...</span>
        </div>
      ) : issues.length === 0 ? (
        <div className="learner-issues-empty">
          <AlertTriangle size={28} style={{ margin: '0 auto 10px', opacity: 0.6 }} />
          <h3>No issues reported yet</h3>
          <p>Issues you report from quizzes or assessments will appear here.</p>
        </div>
      ) : (
        <div className="learner-issues-table-card">
          <table className="learner-issues-table">
            <thead>
              <tr>
                <th>Issue Name</th>
                <th>Course Name</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((issue) => (
                <tr key={issue._id}>
                  <td data-label="Issue Name">
                    <div className="issue-item-title">
                      {issue.itemTitle || (issue.itemType === 'assessment' ? 'Assessment Issue' : 'Quiz Issue')}
                    </div>
                    <div className="issue-item-desc">
                      {issue.description}
                    </div>
                  </td>
                  <td className="issue-course-cell" data-label="Course Name">
                    {issue.courseId?.title || 'Course'}
                  </td>
                  <td data-label="Status">
                    <StatusProgressBubbles status={issue.status} />
                  </td>
                  <td className="issue-actions-cell" data-label="Actions">
                    {issue.status === 'Completed' ? (
                      confirmDeleteId === issue._id ? (
                        <div className="issue-confirm-group">
                          <button
                            type="button"
                            className="issue-btn-confirm"
                            disabled={deletingId === issue._id}
                            onClick={() => handleDelete(issue._id)}
                          >
                            {deletingId === issue._id ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            className="issue-btn-cancel"
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="issue-btn-delete"
                          onClick={() => setConfirmDeleteId(issue._id)}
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
