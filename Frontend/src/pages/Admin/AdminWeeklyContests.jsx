import { useState, useEffect, useCallback } from 'react';
import {
  Trophy,
  Plus,
  Calendar,
  Clock,
  ArrowLeft,
  Trash2,
  XCircle,
  CheckCircle2,
  Loader2
} from 'lucide-react';
import { API_BASE } from '../../config/api';
import { StatusBadge } from '../../components/common/StatusBadge/StatusBadge';

const TABS = [
  { id: 'ALL', label: 'All Contests' },
  { id: 'SCHEDULED', label: 'Scheduled' },
  { id: 'LIVE', label: 'Live' },
  { id: 'COMPLETED', label: 'Completed' },
  { id: 'DRAFT', label: 'Drafts' }
];

const DURATIONS = [
  { label: '1 hour', value: 60 },
  { label: '2 hours', value: 120 },
  { label: '6 hours', value: 360 },
  { label: '12 hours', value: 720 },
  { label: '24 hours', value: 1440 }
];

export function AdminWeeklyContests() {
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [stats, setStats] = useState({ total: 0, scheduled: 0, live: 0, completed: 0, drafts: 0 });
  const [contests, setContests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showCreate, setShowCreate] = useState(false);
  const [editingContestId, setEditingContestId] = useState(null);
  const [confirmDeleteContest, setConfirmDeleteContest] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('General');
  const [questions, setQuestions] = useState([
    { questionText: '', options: ['', '', '', ''], correctOptionIndex: 0, marks: 1 }
  ]);
  const [startDate, setStartDate] = useState('');
  const [startTime, setStartTime] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [rewards, setRewards] = useState({ first: 20, second: 10, third: 5 });

  const [selectedContest, setSelectedContest] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [contestSummary, setContestSummary] = useState(null);

  const getAuthHeaders = () => {
    const token = sessionStorage.getItem('upskillr_token');
    return token ? { Authorization: `Bearer ${token}` } : {};
  };

  const fetchContests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = activeFilter !== 'ALL' ? `?status=${activeFilter}` : '';
      const res = await fetch(`${API_BASE}/admin/contests${qs}`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to load contests.');
      setStats(data.stats || { total: 0, scheduled: 0, live: 0, completed: 0, drafts: 0 });
      setContests(data.contests || []);
    } catch (err) {
      setError(err.message || 'Failed to load contests.');
    } finally {
      setLoading(false);
    }
  }, [activeFilter]);

  useEffect(() => {
    fetchContests();
  }, [fetchContests]);

  const openContestDetails = async (contestId) => {
    try {
      const res = await fetch(`${API_BASE}/admin/contests/${contestId}`, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (data.success) {
        setSelectedContest(data.contest);
        setLeaderboard(data.leaderboard || []);
        setContestSummary(data.summary || null);
      }
    } catch (err) {
      setError('Failed to load contest details.');
    }
  };

  const openEditContest = (c) => {
    setFormError('');
    setEditingContestId(c._id);
    setTitle(c.title || '');
    setDescription(c.description || '');
    setCategory(c.category || 'General');
    setQuestions(
      Array.isArray(c.questions) && c.questions.length > 0
        ? c.questions.map((q) => ({
            questionText: q.questionText || '',
            options: Array.isArray(q.options) && q.options.length === 4 ? [...q.options] : ['', '', '', ''],
            correctOptionIndex: q.correctOptionIndex ?? 0,
            marks: q.marks ?? 1
          }))
        : [{ questionText: '', options: ['', '', '', ''], correctOptionIndex: 0, marks: 1 }]
    );
    if (c.startTime) {
      const istStr = new Date(new Date(c.startTime).getTime() + 330 * 60000).toISOString();
      setStartDate(istStr.slice(0, 10));
      setStartTime(istStr.slice(11, 16));
    } else {
      setStartDate('');
      setStartTime('');
    }
    setDurationMinutes(c.durationMinutes || 60);
    setRewards(c.rewards || { first: 20, second: 10, third: 5 });
    setShowCreate(true);
  };

  const handleSaveContest = async (targetStatus) => {
    setFormError('');
    const validQuestions = questions.filter(
      (q) => q.questionText.trim() && q.options.every((o) => o.trim())
    );
    const combinedStart = startDate && startTime ? `${startDate}T${startTime}:00+05:30` : null;

    setSaving(true);
    try {
      const url = editingContestId
        ? `${API_BASE}/admin/contests/${editingContestId}`
        : `${API_BASE}/admin/contests`;
      const method = editingContestId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({
          title,
          description,
          category,
          questions: validQuestions,
          startTime: combinedStart,
          durationMinutes: Number(durationMinutes),
          timezone: 'Asia/Kolkata',
          rewards,
          status: targetStatus
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || 'Failed to save contest.');
      }
      setShowCreate(false);
      setEditingContestId(null);
      setStep(1);
      setTitle('');
      setDescription('');
      fetchContests();
    } catch (err) {
      setFormError(err.message || 'Failed to save contest.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteContest) return;
    setDeleting(true);
    setError('');
    try {
      const res = await fetch(`${API_BASE}/admin/contests/${confirmDeleteContest._id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to delete contest.');
      setConfirmDeleteContest(null);
      fetchContests();
    } catch (err) {
      setError(err.message || 'Failed to delete contest.');
      setConfirmDeleteContest(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleCancelContest = async (id) => {
    await fetch(`${API_BASE}/admin/contests/${id}/cancel`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include'
    });
    setSelectedContest(null);
    fetchContests();
  };

  const handleDeleteDraft = async (id) => {
    await fetch(`${API_BASE}/admin/contests/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include'
    });
    setSelectedContest(null);
    fetchContests();
  };

  if (showCreate) {
    const validQuestions = questions.filter(
      (q) => q.questionText.trim() && q.options.every((o) => o.trim())
    );
    const computedEnd =
      startDate && startTime
        ? new Date(new Date(`${startDate}T${startTime}:00+05:30`).getTime() + Number(durationMinutes) * 60000).toLocaleString()
        : 'Not scheduled yet';

    const totalContestMarks = questions.reduce(
      (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
      0
    );

    return (
      <div className="admin-announcements-wrap">
        <button type="button" className="admin-back-link" onClick={() => setShowCreate(false)}>
          <ArrowLeft size={15} />
          <span>Back to Weekly Contests</span>
        </button>

        <div className="admin-page-header">
          <div>
            <h1 className="admin-page-title">Create Weekly Contest</h1>
            <p className="admin-page-subtitle">Configure contest details, quiz questions, schedule, and rewards.</p>
          </div>
        </div>

        {formError && (
          <div className="admin-feedback-banner error" role="alert">
            <span>{formError}</span>
          </div>
        )}

        {/* Section 1: Contest Information */}
        <section className="admin-cd-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <h3 className="admin-analytics-title">1. Contest Information</h3>
          <div className="admin-form-group">
            <label className="admin-form-label">Contest Title *</label>
            <input className="admin-form-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g., Weekly DSA Challenge #1" />
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label">Description & Announcement *</label>
            <textarea className="admin-form-textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Explain topics, schedule, participation rules, and rewards..." />
          </div>
          <div className="admin-form-group">
            <label className="admin-form-label">Topic / Category</label>
            <input className="admin-form-input" value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
        </section>

        {/* Section 2: Quiz Questions */}
        <section className="admin-cd-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h3 className="admin-analytics-title">2. Quiz Questions ({questions.length})</h3>
              <p className="admin-analytics-sub" style={{ marginTop: '4px' }}>
                Total Contest Score: <strong className="admin-contest-total-score">{totalContestMarks} Marks</strong>
              </p>
            </div>
            <button
              type="button"
              className="admin-create-ann-btn"
              onClick={() =>
                setQuestions((prev) => [
                  ...prev,
                  { questionText: '', options: ['', '', '', ''], correctOptionIndex: 0, marks: 1 }
                ])
              }
            >
              <Plus size={15} />
              <span>Add Question</span>
            </button>
          </div>

          {questions.map((q, qIdx) => (
            <div
              key={qIdx}
              className="admin-contest-question-card"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: '14px' }}>Question {qIdx + 1}</strong>
                {questions.length > 1 && (
                  <button
                    type="button"
                    className="admin-ann-delete-btn"
                    onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                    title="Remove question"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>

              <input
                className="admin-form-input"
                placeholder="Enter question text..."
                value={q.questionText}
                onChange={(e) => {
                  const next = [...questions];
                  next[qIdx] = { ...next[qIdx], questionText: e.target.value };
                  setQuestions(next);
                }}
              />

              <div className="admin-modal-meta-grid">
                {q.options.map((opt, oIdx) => (
                  <input
                    key={oIdx}
                    className="admin-form-input"
                    placeholder={`Option ${oIdx + 1}`}
                    value={opt}
                    onChange={(e) => {
                      const next = [...questions];
                      const opts = [...next[qIdx].options];
                      opts[oIdx] = e.target.value;
                      next[qIdx] = { ...next[qIdx], options: opts };
                      setQuestions(next);
                    }}
                  />
                ))}
              </div>

              <div className="admin-modal-meta-grid">
                <div className="admin-form-group">
                  <label className="admin-form-label">Correct Answer</label>
                  <select
                    className="admin-form-select"
                    value={q.correctOptionIndex}
                    onChange={(e) => {
                      const next = [...questions];
                      next[qIdx] = { ...next[qIdx], correctOptionIndex: Number(e.target.value) };
                      setQuestions(next);
                    }}
                  >
                    <option value={0}>Option 1</option>
                    <option value={1}>Option 2</option>
                    <option value={2}>Option 3</option>
                    <option value={3}>Option 4</option>
                  </select>
                </div>
                <div className="admin-form-group">
                  <label className="admin-form-label">Marks (default: 1)</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="1"
                    className="admin-form-input"
                    value={q.marks ?? ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      const next = [...questions];
                      next[qIdx] = {
                        ...next[qIdx],
                        marks: val === '' ? '' : Math.max(1, Number(val))
                      };
                      setQuestions(next);
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </section>

        {/* Section 3: Scheduling */}
        <section className="admin-cd-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <h3 className="admin-analytics-title">3. Scheduling (Asia/Kolkata · IST)</h3>
          <div className="admin-modal-meta-grid">
            <div className="admin-form-group">
              <label className="admin-form-label">Start Date</label>
              <input type="date" className="admin-form-input" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">Start Time</label>
              <input type="time" className="admin-form-input" value={startTime} onChange={(e) => setStartTime(e.target.value)} />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">Duration</label>
              <select className="admin-form-select" value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value))}>
                {DURATIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">Calculated End Time</label>
              <div className="admin-computed-readonly">
                {computedEnd}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: Rewards */}
        <section className="admin-cd-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <h3 className="admin-analytics-title">4. Rewards Configuration</h3>
          <div className="admin-modal-meta-grid">
            <div className="admin-form-group">
              <label className="admin-form-label">1st Place Points</label>
              <input type="number" className="admin-form-input" value={rewards.first} onChange={(e) => setRewards({ ...rewards, first: Number(e.target.value) })} />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">2nd Place Points</label>
              <input type="number" className="admin-form-input" value={rewards.second} onChange={(e) => setRewards({ ...rewards, second: Number(e.target.value) })} />
            </div>
            <div className="admin-form-group">
              <label className="admin-form-label">3rd Place Points</label>
              <input type="number" className="admin-form-input" value={rewards.third} onChange={(e) => setRewards({ ...rewards, third: Number(e.target.value) })} />
            </div>
          </div>
        </section>

        {/* Section 5: Review & Save */}
        <section className="admin-cd-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div style={{ fontSize: '13.5px', lineHeight: 1.6 }}>
            <div><strong>Ready Questions:</strong> {validQuestions.length} of {questions.length}</div>
            <div><strong>Rewards:</strong> 1st: {rewards.first} pts · 2nd: {rewards.second} pts · 3rd: {rewards.third} pts</div>
          </div>
          <div style={{ display: 'flex', gap: '12px' }}>
            <button type="button" className="admin-btn-cancel" disabled={saving} onClick={() => handleSaveContest('DRAFT')}>
              Save as Draft
            </button>
            <button type="button" className="admin-btn-publish" disabled={saving} onClick={() => handleSaveContest('SCHEDULED')}>
              <CheckCircle2 size={14} />
              <span>{saving ? 'Saving...' : 'Schedule Contest'}</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (selectedContest) {
    const totalParticipants = contestSummary?.totalParticipants ?? leaderboard.length;
    const topFiveLeaderboard = leaderboard
      .filter((row) => row.status !== 'in_progress' && row.rank !== null && row.rank !== undefined)
      .slice(0, 5);
    const totalContestMarks = questions.reduce(
      (sum, q) => sum + (Number(q.marks) > 0 ? Number(q.marks) : 1),
      0
    );

    return (
      <div className="admin-announcements-wrap">
        <button
          type="button"
          className="admin-back-link"
          onClick={() => {
            setSelectedContest(null);
            setLeaderboard([]);
            setContestSummary(null);
          }}
        >
          <ArrowLeft size={15} />
          <span>Back to Weekly Contests</span>
        </button>

        <div className="admin-page-header">
          <div>
            <h1 className="admin-page-title">{selectedContest.title}</h1>
            <p className="admin-page-subtitle">{selectedContest.description}</p>
          </div>
          <div style={{ display: 'flex', gap: '10px' }}>
            {selectedContest.status === 'DRAFT' && (
              <button type="button" className="admin-ann-delete-btn" onClick={() => handleDeleteDraft(selectedContest._id)}>
                <Trash2 size={16} />
              </button>
            )}
            {selectedContest.status === 'SCHEDULED' && (
              <button type="button" className="admin-ann-expire-btn" onClick={() => handleCancelContest(selectedContest._id)}>
                <XCircle size={14} style={{ marginRight: '6px' }} />
                Cancel Contest
              </button>
            )}
          </div>
        </div>

        <section className="admin-stats-grid">
          <div className="admin-stat-card">
            <span className="admin-stat-label">STATUS</span>
            <span className="admin-stat-value" style={{ fontSize: '20px' }}>{selectedContest.status}</span>
          </div>
          <div className="admin-stat-card">
            <span className="admin-stat-label">QUESTIONS</span>
            <span className="admin-stat-value">{selectedContest.questions?.length || 0}</span>
          </div>
          <div className="admin-stat-card">
            <span className="admin-stat-label">DURATION</span>
            <span className="admin-stat-value" style={{ fontSize: '20px' }}>{selectedContest.durationMinutes} min</span>
          </div>
          <div className="admin-stat-card">
            <span className="admin-stat-label">PARTICIPANTS</span>
            <span className="admin-stat-value">{totalParticipants}</span>
          </div>
        </section>

        <section className="admin-table-card">
          <h3 className="admin-analytics-title" style={{ marginBottom: '12px' }}>Contest Leaderboard</h3>
          {topFiveLeaderboard.length === 0 ? (
            <div className="admin-alert-empty">
              No participants yet. The leaderboard will populate when learners start submitting the contest.
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Learner</th>
                  <th>Score</th>
                  <th>Time Taken</th>
                  <th>Percentage</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {topFiveLeaderboard.map((row, idx) => (
                  <tr key={row._id || `${row.rank}-${row.learnerName}-${idx}`}>
                    <td>{row.rank ? `#${row.rank}` : '-'}</td>
                    <td>{row.learnerName}</td>
                    <td>{row.score}</td>
                    <td>{Math.floor((row.timeTakenSeconds || 0) / 60)}m {(row.timeTakenSeconds || 0) % 60}s</td>
                    <td>{row.percentage}%</td>
                    <td><StatusBadge status={row.status} label={row.status} size="sm" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="admin-announcements-wrap">
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Weekly Contests</h1>
          <p className="admin-page-subtitle">Create, schedule, and manage weekly learning competitions.</p>
        </div>
        <button type="button" className="admin-create-ann-btn" onClick={() => setShowCreate(true)}>
          <Plus size={16} />
          <span>Create Contest</span>
        </button>
      </div>

      <section className="admin-stats-grid">
        <div className="admin-stat-card">
          <span className="admin-stat-label">TOTAL CONTESTS</span>
          <span className="admin-stat-value">{stats.total}</span>
        </div>
        <div className="admin-stat-card">
          <span className="admin-stat-label">SCHEDULED CONTESTS</span>
          <span className="admin-stat-value">{stats.scheduled}</span>
        </div>
        <div className="admin-stat-card">
          <span className="admin-stat-label">LIVE CONTESTS</span>
          <span className="admin-stat-value">{stats.live}</span>
        </div>
        <div className="admin-stat-card">
          <span className="admin-stat-label">COMPLETED CONTESTS</span>
          <span className="admin-stat-value">{stats.completed}</span>
        </div>
      </section>

      <div className="admin-timeframe-group" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`admin-timeframe-btn ${activeFilter === t.id ? 'active' : ''}`}
            onClick={() => setActiveFilter(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && <div className="admin-alert-empty is-error">{error}</div>}

      {loading ? (
        <div className="admin-alert-empty"><Loader2 size={16} className="animate-spin" /> Loading contests...</div>
      ) : contests.length === 0 ? (
        <section className="admin-cd-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <Trophy size={36} className="admin-contest-empty-icon" />
          <h3 className="admin-analytics-title">No contests created yet.</h3>
          <p className="admin-analytics-sub" style={{ marginBottom: '18px' }}>
            Create your first weekly contest to engage learners through competitive quizzes and rewards.
          </p>
          <button type="button" className="admin-create-ann-btn" onClick={() => setShowCreate(true)}>
            <Plus size={16} />
            <span>Create Contest</span>
          </button>
        </section>
      ) : (
        <section className="admin-table-card">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Contest</th>
                <th>Category</th>
                <th>Status</th>
                <th>Start (IST)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {contests.map((c) => (
                <tr key={c._id}>
                  <td style={{ fontWeight: 600 }}>{c.title}</td>
                  <td>{c.category}</td>
                  <td><StatusBadge status={c.status} label={c.status} size="sm" /></td>
                  <td>{c.startTime ? new Date(c.startTime).toLocaleString() : 'Not scheduled'}</td>
                  <td style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button type="button" className="admin-view-details-btn" onClick={() => openContestDetails(c._id)}>
                      Manage
                    </button>
                    {['DRAFT', 'SCHEDULED'].includes(c.status) && (
                      <button
                        type="button"
                        className="admin-ann-expire-btn"
                        onClick={() => openEditContest(c)}
                        title="Edit contest"
                      >
                        Edit
                      </button>
                    )}
                    {['DRAFT', 'SCHEDULED', 'CANCELLED'].includes(c.status) && (
                      <button
                        type="button"
                        className="admin-ann-delete-btn"
                        onClick={() => setConfirmDeleteContest(c)}
                        title="Delete contest"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {confirmDeleteContest && (
        <div className="admin-modal-overlay" onClick={() => setConfirmDeleteContest(null)}>
          <div className="admin-modal-card" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Delete Contest</h2>
              <button type="button" className="admin-modal-close" onClick={() => setConfirmDeleteContest(null)}>×</button>
            </div>
            <div className="admin-modal-body">
              <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.5 }}>
                Are you sure you want to permanently delete <strong>{confirmDeleteContest.title}</strong>?
              </p>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setConfirmDeleteContest(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-destructive"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  style={{ minHeight: '38px', padding: '0 16px' }}
                >
                  {deleting ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
