import { useState, useEffect, useCallback, useRef } from 'react';
import {
  ArrowLeft,
  User,
  Star,
  FileText,
  Calendar,
  GraduationCap,
  Briefcase,
  Award,
  Download,
  ExternalLink,
  Eye,
  CheckCircle2,
  XCircle,
  Edit3,
  Clock,
  Send,
  PauseCircle,
  PlayCircle,
  MessageSquare,
  Mail,
  X,
  AlertTriangle,
  Loader2,
  Video,
  Globe,
  Link as LinkIcon
} from 'lucide-react';
import { API_BASE } from '../../config/api';

const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'qualifications', label: 'Qualifications' },
  { id: 'experience', label: 'Experience & Expertise' },
  { id: 'documents', label: 'Documents' },
  { id: 'activity', label: 'Activity Log' }
];

const getInitials = (name) => {
  if (!name) return 'IN';
  const parts = name.trim().split(/\s+/);
  return parts.length >= 2
    ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
    : name.slice(0, 2).toUpperCase();
};

const formatDateTime = (dateVal) => {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
  const timePart = d.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit'
  });
  return `${datePart} • ${timePart}`;
};

const formatDateOnly = (dateVal) => {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
};

const formatFileSize = (bytes) => {
  if (!bytes || bytes <= 0) return '';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

const resolveSelectValue = (val, otherVal) => {
  if (!val) return '';
  if (val === 'Other' || val.toLowerCase().startsWith('other')) {
    return (otherVal || '').trim() || '';
  }
  return val;
};

export const getStatusDisplay = (status) => {
  const s = status === 'submitted' ? 'pending' : (status || 'pending');
  if (s === 'approved') return { key: 'approved', label: 'Approved' };
  if (s === 'rejected') return { key: 'rejected', label: 'Rejected' };
  if (s === 'changes_requested') return { key: 'changes_requested', label: 'Changes Requested' };
  return { key: 'pending', label: 'Pending' };
};

export function InstructorReviewDetail({
  mode = 'application', // 'application' | 'instructor'
  targetId,
  onBack,
  onActionCompleted,
  getAuthHeaders
}) {
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [avatarError, setAvatarError] = useState(false);

  // Notes & Application Actions State
  const [reviewNotes, setReviewNotes] = useState('');
  const [notesSaving, setNotesSaving] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  // Confirmation / Action Modals
  const [confirmApproveOpen, setConfirmApproveOpen] = useState(false);
  const [rejectModalOpen, setRejectModalOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');
  const [changesModalOpen, setChangesModalOpen] = useState(false);
  const [changesInstructions, setChangesInstructions] = useState('');

  // Instructor-exclusive State (Messaging + Pause/Resume)
  const [messageModalOpen, setMessageModalOpen] = useState(false);
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgSending, setMsgSending] = useState(false);
  const [pauseModalOpen, setPauseModalOpen] = useState(false);
  const [pauseReason, setPauseReason] = useState('');
  const [resumeModalOpen, setResumeModalOpen] = useState(false);

  // Document Preview Modal State
  const [docPreview, setDocPreview] = useState({
    open: false,
    title: '',
    mimeType: '',
    blobUrl: '',
    rawUrl: '',
    originalName: '',
    loading: false,
    error: ''
  });
  const activeBlobUrlRef = useRef('');

  const revokeActiveBlob = () => {
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = '';
    }
  };

  useEffect(() => {
    return () => {
      revokeActiveBlob();
    };
  }, []);

  const fetchDetail = useCallback(async () => {
    if (!targetId) return;
    setLoading(true);
    setError('');
    setAvatarError(false);
    try {
      const endpoint =
        mode === 'instructor'
          ? `${API_BASE}/admin/instructors/${targetId}`
          : `${API_BASE}/admin/applications/${targetId}`;
      const res = await fetch(endpoint, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setError(data.message || 'Failed to load details.');
        return;
      }
      setDetail(data);
      setReviewNotes(data.application?.reviewNotes || '');
    } catch (err) {
      console.error('Error loading review details:', err);
      setError('Network error while loading details.');
    } finally {
      setLoading(false);
    }
  }, [mode, targetId, getAuthHeaders]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  const handleClosePreview = () => {
    revokeActiveBlob();
    setDocPreview({
      open: false,
      title: '',
      mimeType: '',
      blobUrl: '',
      rawUrl: '',
      originalName: '',
      loading: false,
      error: ''
    });
  };

  const handleViewDocument = async (fileObj, titleFallback = 'Document') => {
    if (!fileObj?.url) return;
    revokeActiveBlob();
    const displayTitle = fileObj.originalName || titleFallback;
    setDocPreview({
      open: true,
      title: displayTitle,
      mimeType: fileObj.mimeType || '',
      blobUrl: '',
      rawUrl: fileObj.url,
      originalName: fileObj.originalName || titleFallback,
      loading: true,
      error: ''
    });

    try {
      const proxyUrl = `${API_BASE}/admin/documents/proxy?url=${encodeURIComponent(fileObj.url)}&filename=${encodeURIComponent(displayTitle)}`;
      const res = await fetch(proxyUrl, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (!res.ok) {
        let errText = 'Could not load document preview.';
        try {
          const errJson = await res.json();
          if (errJson?.message) errText = errJson.message;
        } catch (_) {}
        throw new Error(errText);
      }
      const contentType = res.headers.get('content-type') || fileObj.mimeType || 'application/pdf';
      const blob = await res.blob();
      const typedBlob = new Blob([blob], { type: contentType });
      const blobUrl = URL.createObjectURL(typedBlob);
      activeBlobUrlRef.current = blobUrl;

      setDocPreview((prev) => ({
        ...prev,
        mimeType: contentType,
        blobUrl,
        loading: false
      }));
    } catch (err) {
      setDocPreview((prev) => ({
        ...prev,
        loading: false,
        error: err.message || 'Unable to preview this document.'
      }));
    }
  };

  const handleDownloadDocument = async (fileObj, fallbackName = 'document') => {
    if (!fileObj?.url) return;
    const filename = fileObj.originalName || fallbackName;
    try {
      const proxyUrl = `${API_BASE}/admin/documents/proxy?url=${encodeURIComponent(fileObj.url)}&filename=${encodeURIComponent(filename)}&download=1`;
      const res = await fetch(proxyUrl, {
        headers: getAuthHeaders(),
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Failed to download document.');
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Document download failed.' });
    }
  };

  const handleSaveNotes = async () => {
    if (!detail?.application?._id) return;
    setNotesSaving(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE}/admin/applications/${detail.application._id}/notes`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({ reviewNotes })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to save notes.');
      setFeedback({ type: 'success', message: 'Review notes saved.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setNotesSaving(false);
    }
  };

  const handleApprove = async () => {
    if (!detail?.application?._id) return;
    setActionBusy(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE}/admin/applications/${detail.application._id}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({ reviewNotes })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to approve application.');
      setConfirmApproveOpen(false);
      onActionCompleted?.({
        action: 'approved',
        message: data.message || 'Application approved successfully.',
        emailSent: data.emailSent
      });
    } catch (err) {
      setConfirmApproveOpen(false);
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleReject = async (e) => {
    e.preventDefault();
    if (!detail?.application?._id) return;
    setActionBusy(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE}/admin/applications/${detail.application._id}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({ reason: rejectionReason, reviewNotes })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to reject application.');
      setRejectModalOpen(false);
      setRejectionReason('');
      onActionCompleted?.({
        action: 'rejected',
        message: data.message || 'Application rejected.'
      });
    } catch (err) {
      setRejectModalOpen(false);
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleRequestChanges = async (e) => {
    e.preventDefault();
    if (!changesInstructions.trim()) {
      setFeedback({ type: 'error', message: 'Please specify the required changes before submitting.' });
      return;
    }
    if (!detail?.application?._id) return;
    setActionBusy(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE}/admin/applications/${detail.application._id}/request-changes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({ instructions: changesInstructions.trim(), reviewNotes })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to request changes.');
      setChangesModalOpen(false);
      setChangesInstructions('');
      setDetail(data);
      setFeedback({ type: 'success', message: data.message || 'Changes requested and saved.' });
      onActionCompleted?.({
        action: 'changes_requested',
        stayInDetail: true,
        message: data.message
      });
    } catch (err) {
      setChangesModalOpen(false);
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!msgBody.trim() || !detail?.instructor?._id) return;
    setMsgSending(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE}/admin/instructors/${detail.instructor._id}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({
          subject: msgSubject.trim(),
          message: msgBody.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to send message.');
      setMsgSubject('');
      setMsgBody('');
      setMessageModalOpen(false);
      await fetchDetail();
      if (data.isPausedTarget && !data.emailSent) {
        setFeedback({
          type: 'error',
          message: data.message || 'Message saved, but email delivery failed. Use Retry Email below.'
        });
      } else {
        setFeedback({ type: 'success', message: data.message || 'Message sent to instructor.' });
      }
      onActionCompleted?.({ action: 'message_sent', stayInDetail: true });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setMsgSending(false);
    }
  };

  const handleRetryMessageEmail = async (messageId) => {
    if (!detail?.instructor?._id || !messageId) return;
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(
        `${API_BASE}/admin/instructors/${detail.instructor._id}/messages/${messageId}/retry-email`,
        {
          method: 'POST',
          headers: getAuthHeaders(),
          credentials: 'include'
        }
      );
      const data = await res.json();
      await fetchDetail();
      setFeedback({
        type: data.emailSent ? 'success' : 'error',
        message: data.message || (data.emailSent ? 'Email delivered.' : 'Email retry failed.')
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err.message || 'Failed to retry email.' });
    }
  };

  const handlePauseAccount = async (e) => {
    e.preventDefault();
    if (!detail?.instructor?._id) return;
    setActionBusy(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE}/admin/instructors/${detail.instructor._id}/pause`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include',
        body: JSON.stringify({ reason: pauseReason.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to pause account.');
      setPauseModalOpen(false);
      setPauseReason('');
      setDetail((prev) => ({ ...prev, ...data }));
      setFeedback({ type: 'success', message: data.message || 'Instructor account paused.' });
      onActionCompleted?.({ action: 'paused', stayInDetail: true });
    } catch (err) {
      setPauseModalOpen(false);
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setActionBusy(false);
    }
  };

  const handleResumeAccount = async () => {
    if (!detail?.instructor?._id) return;
    setActionBusy(true);
    setFeedback({ type: '', message: '' });
    try {
      const res = await fetch(`${API_BASE}/admin/instructors/${detail.instructor._id}/resume`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...getAuthHeaders() },
        credentials: 'include'
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.message || 'Failed to resume account.');
      setResumeModalOpen(false);
      setDetail((prev) => ({ ...prev, ...data }));
      setFeedback({ type: 'success', message: data.message || 'Instructor account resumed.' });
      onActionCompleted?.({ action: 'resumed', stayInDetail: true });
    } catch (err) {
      setResumeModalOpen(false);
      setFeedback({ type: 'error', message: err.message });
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="admin-detail-state-card">
        <Loader2 size={24} className="animate-spin" />
        <span>Loading {mode === 'instructor' ? 'instructor profile' : 'application details'}...</span>
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="admin-review-container">
        <button type="button" className="admin-back-link" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>{mode === 'instructor' ? 'Back to Instructors' : 'Back to Instructor Applications'}</span>
        </button>
        <div className="admin-feedback-banner error" role="alert">
          {error || 'Record not found.'}
        </div>
      </div>
    );
  }

  const { application, instructor, messages = [], stats } = detail;
  const pInfo = application?.personalInfo || {};
  const profInfo = application?.professionalInfo || {};
  const edu = application?.education || {};
  const teach = application?.teachingExperience || {};
  const coursesExp = application?.coursesExpertise || {};
  const docs = application?.documents || {};

  const statusInfo = getStatusDisplay(application?.applicationStatus);
  const isPaused = instructor?.accountStatus === 'paused';

  // Strictly real database fields (only non-empty values rendered)
  const phoneDisplay = pInfo.phone ? `${pInfo.countryCode || ''} ${pInfo.phone}`.trim() : '';
  const locationDisplay = [pInfo.location, pInfo.country].filter((v) => v && String(v).trim()).join(', ');
  const profTitle =
    resolveSelectValue(pInfo.professionalTitle, pInfo.professionalTitleOther) ||
    instructor?.designation ||
    '';

  const skills = Array.isArray(instructor?.keySkills) ? instructor.keySkills.filter(Boolean) : [];
  const primaryCategory = resolveSelectValue(coursesExp.primaryCategory, coursesExp.primaryCategoryOther);
  const knownLanguages = Array.isArray(pInfo.languagesKnown) ? pInfo.languagesKnown.filter(Boolean) : [];

  const degreeDisplay = resolveSelectValue(edu.degree, edu.degreeOther);
  const fieldOfStudyDisplay = resolveSelectValue(edu.fieldOfStudy, edu.fieldOfStudyOther);

  const teachingStyles =
    Array.isArray(teach.primaryTeachingStyles) && teach.primaryTeachingStyles.length > 0
      ? teach.primaryTeachingStyles
      : Array.isArray(teach.preferredTeachingStyles) && teach.preferredTeachingStyles.length > 0
        ? teach.preferredTeachingStyles
        : [teach.primaryTeachingStyle, teach.preferredTeachingStyle].filter(Boolean);

  const certifications = Array.isArray(coursesExp.certifications) ? coursesExp.certifications : [];
  const hasResume = Boolean(docs.resume?.url);
  const certDocuments = certifications.filter((c) => c?.certificateFile?.url);
  const hasAnyDocuments = hasResume || certDocuments.length > 0 || Boolean(docs.idDocumentRef) || Boolean(docs.additionalNotes);

  return (
    <div className="admin-review-container">
      {/* Top Bar Back + Quick Instructor Controls */}
      <div className="admin-review-top-row">
        <button type="button" className="admin-back-link" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>{mode === 'instructor' ? 'Back to Instructors' : 'Back to Instructor Applications'}</span>
        </button>

        {mode === 'instructor' && (
          <div className="admin-instructor-header-actions">
            <button
              type="button"
              className="admin-btn-secondary-action"
              onClick={() => setMessageModalOpen(true)}
            >
              <MessageSquare size={15} />
              <span>Send Message</span>
            </button>

            {isPaused ? (
              <button
                type="button"
                className="admin-btn-approve"
                onClick={() => setResumeModalOpen(true)}
                disabled={actionBusy}
              >
                <PlayCircle size={15} />
                <span>Resume Account</span>
              </button>
            ) : (
              <button
                type="button"
                className="admin-btn-warning"
                onClick={() => setPauseModalOpen(true)}
                disabled={actionBusy}
              >
                <PauseCircle size={15} />
                <span>Pause Account</span>
              </button>
            )}
          </div>
        )}
      </div>

      {feedback.message && (
        <div className={`admin-feedback-banner ${feedback.type}`} role="alert">
          <span>{feedback.message}</span>
          <button
            type="button"
            className="admin-feedback-close"
            onClick={() => setFeedback({ type: '', message: '' })}
            aria-label="Dismiss message"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Main Card Container (Matches 2nd Reference Image Structure & UpSkillR Theme) */}
      <section className="admin-review-card">
        {/* Profile Header */}
        <div className="admin-review-header">
          <div className="admin-review-identity">
            {instructor?.avatar && !avatarError ? (
              <img
                src={instructor.avatar}
                alt={instructor.fullName}
                className="admin-review-avatar"
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
              />
            ) : (
              <div className="admin-review-avatar-initials">
                {getInitials(instructor?.fullName)}
              </div>
            )}
            <div className="admin-review-identity-text">
              <h1 className="admin-review-name">{instructor?.fullName || 'Instructor'}</h1>
              <div className="admin-review-email">{instructor?.email}</div>
            </div>
          </div>

          <div className="admin-review-badges">
            <span className={`admin-app-badge status-${statusInfo.key}`}>
              {statusInfo.key === 'approved' && <CheckCircle2 size={13} />}
              {statusInfo.key === 'pending' && <Clock size={13} />}
              {statusInfo.key === 'changes_requested' && <Edit3 size={13} />}
              {statusInfo.key === 'rejected' && <XCircle size={13} />}
              <span>{statusInfo.label}</span>
            </span>

            {mode === 'instructor' && (
              <span className={`admin-app-badge account-${isPaused ? 'paused' : 'active'}`}>
                <span className="admin-badge-dot" />
                <span>{isPaused ? 'Paused' : 'Active'}</span>
              </span>
            )}
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="admin-review-tabs" role="tablist" aria-label="Application detail sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`admin-review-tab ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.id === 'documents' && (hasResume || certDocuments.length > 0) && (
                <span className="admin-tab-mini-count">
                  {(hasResume ? 1 : 0) + certDocuments.length}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Tab Body */}
        <div className="admin-review-body">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="admin-overview-stack">
              {statusInfo.key === 'changes_requested' && application?.changesRequestedReason && (
                <div className="admin-changes-callout">
                  <div className="admin-callout-title">
                    <Edit3 size={15} />
                    <span>Requested Changes Sent to Applicant</span>
                  </div>
                  <p className="admin-callout-text">{application.changesRequestedReason}</p>
                </div>
              )}

              {mode === 'instructor' && isPaused && (
                <div className="admin-changes-callout paused">
                  <div className="admin-callout-title">
                    <PauseCircle size={15} />
                    <span>Instructor Account Temporarily Paused</span>
                  </div>
                  <p className="admin-callout-text">
                    {instructor.pauseReason || 'This instructor is currently restricted from accessing the Instructor Dashboard. Their courses and records remain preserved.'}
                  </p>
                </div>
              )}

              <div className="admin-overview-grid-2">
                {/* Profile Details */}
                <div className="admin-info-card">
                  <div className="admin-info-card-title">
                    <User size={16} className="admin-info-icon" />
                    <span>Profile Details</span>
                  </div>
                  <div className="admin-kv-grid">
                    {instructor?.fullName && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Full Name</span>
                        <span className="admin-kv-value">{instructor.fullName}</span>
                      </div>
                    )}
                    {instructor?.email && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Email</span>
                        <span className="admin-kv-value">{instructor.email}</span>
                      </div>
                    )}
                    {phoneDisplay && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Phone</span>
                        <span className="admin-kv-value">{phoneDisplay}</span>
                      </div>
                    )}
                    {locationDisplay && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Location</span>
                        <span className="admin-kv-value">{locationDisplay}</span>
                      </div>
                    )}
                    {profTitle && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Professional Title</span>
                        <span className="admin-kv-value">{profTitle}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Expertise & Interests */}
                {(skills.length > 0 || primaryCategory || knownLanguages.length > 0) && (
                  <div className="admin-info-card">
                    <div className="admin-info-card-title">
                      <Star size={16} className="admin-info-icon" />
                      <span>Expertise &amp; Interests</span>
                    </div>

                    {skills.length > 0 && (
                      <div className="admin-chip-section">
                        <div className="admin-kv-label">Skills</div>
                        <div className="admin-skill-chips">
                          {skills.map((skill, idx) => (
                            <span key={`${skill}-${idx}`} className="admin-skill-chip">
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {primaryCategory && (
                      <div className="admin-kv-item" style={{ marginTop: skills.length > 0 ? '12px' : 0 }}>
                        <span className="admin-kv-label">Area of Expertise</span>
                        <span className="admin-kv-value">{primaryCategory}</span>
                      </div>
                    )}

                    {knownLanguages.length > 0 && (
                      <div className="admin-kv-item" style={{ marginTop: '12px' }}>
                        <span className="admin-kv-label">Languages Known</span>
                        <span className="admin-kv-value">{knownLanguages.join(', ')}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* About + Application Information Row */}
              <div className="admin-overview-grid-meta">
                {instructor?.bio?.trim() && (
                  <div className="admin-info-card">
                    <div className="admin-info-card-title">
                      <FileText size={16} className="admin-info-icon" />
                      <span>About</span>
                    </div>
                    <p className="admin-bio-paragraph">{instructor.bio}</p>
                  </div>
                )}

                <div className="admin-info-card">
                  <div className="admin-info-card-title">
                    <Calendar size={16} className="admin-info-icon" />
                    <span>Application Date</span>
                  </div>
                  <div className="admin-kv-value">
                    {formatDateTime(application?.submittedAt || application?.createdAt) || '—'}
                  </div>
                  {application?.resubmittedAt && (
                    <div className="admin-kv-sub" style={{ marginTop: '6px' }}>
                      Resubmitted: {formatDateTime(application.resubmittedAt)}
                    </div>
                  )}
                  {mode === 'instructor' && (application?.approvedAt || instructor?.approvedAt) && (
                    <div className="admin-kv-sub" style={{ marginTop: '6px' }}>
                      Approved: {formatDateOnly(application?.approvedAt || instructor?.approvedAt)}
                    </div>
                  )}
                </div>

                <div className="admin-info-card">
                  <div className="admin-info-card-title">
                    <GraduationCap size={16} className="admin-info-icon" />
                    <span>Applied For</span>
                  </div>
                  <div className="admin-kv-value">Instructor</div>
                  {mode === 'instructor' && stats && (
                    <div className="admin-kv-sub" style={{ marginTop: '6px' }}>
                      {stats.publishedCoursesCount} published · {stats.coursesCount} total courses
                    </div>
                  )}
                </div>
              </div>

              {/* Review Notes (Optional) — Shown in Application Review */}
              {mode === 'application' && (
                <div className="admin-notes-card">
                  <div className="admin-notes-header">
                    <div className="admin-notes-title">
                      <Edit3 size={15} />
                      <span>Review Notes</span>
                      <span className="admin-notes-opt">(Optional)</span>
                    </div>
                    <button
                      type="button"
                      className="admin-notes-save-btn"
                      onClick={handleSaveNotes}
                      disabled={notesSaving}
                    >
                      {notesSaving ? 'Saving...' : 'Save Notes'}
                    </button>
                  </div>
                  <textarea
                    className="admin-notes-textarea"
                    rows={3}
                    placeholder="Add internal review notes here..."
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                  />
                </div>
              )}

              {/* Admin Messages History Card inside Approved Instructor Overview */}
              {mode === 'instructor' && (
                <div className="admin-info-card">
                  <div className="admin-info-card-header-row">
                    <div className="admin-info-card-title">
                      <MessageSquare size={16} className="admin-info-icon" />
                      <span>Admin Messages ({messages.length})</span>
                    </div>
                    <button
                      type="button"
                      className="admin-view-details-btn"
                      onClick={() => setMessageModalOpen(true)}
                    >
                      New Message
                    </button>
                  </div>
                  {messages.length === 0 ? (
                    <p className="admin-muted-empty">No messages sent to this instructor yet.</p>
                  ) : (
                    <div className="admin-msg-history-list">
                      {messages.map((m) => (
                        <div key={m._id} className="admin-msg-history-item">
                          <div className="admin-msg-history-top">
                            <span className="admin-msg-sender-tag">
                              Sent by {m.senderName || 'Administrator'}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              {m.emailStatus === 'sent' && (
                                <span className="admin-email-status-pill sent">Email Sent</span>
                              )}
                              {m.emailStatus === 'failed' && (
                                <>
                                  <span className="admin-email-status-pill failed">Email Failed</span>
                                  <button
                                    type="button"
                                    className="admin-notes-save-btn"
                                    onClick={() => handleRetryMessageEmail(m._id)}
                                  >
                                    Retry Email
                                  </button>
                                </>
                              )}
                              <span className="admin-msg-time">{formatDateTime(m.createdAt)}</span>
                            </div>
                          </div>
                          {m.subject && <div className="admin-msg-subject">{m.subject}</div>}
                          <p className="admin-msg-text">{m.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: QUALIFICATIONS */}
          {activeTab === 'qualifications' && (
            <div className="admin-overview-stack">
              <div className="admin-info-card">
                <div className="admin-info-card-title">
                  <GraduationCap size={16} className="admin-info-icon" />
                  <span>Educational Background</span>
                </div>
                {degreeDisplay || fieldOfStudyDisplay || edu.institution || edu.graduationYear ? (
                  <div className="admin-kv-grid">
                    {degreeDisplay && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Highest Degree</span>
                        <span className="admin-kv-value">{degreeDisplay}</span>
                      </div>
                    )}
                    {fieldOfStudyDisplay && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Field of Study</span>
                        <span className="admin-kv-value">{fieldOfStudyDisplay}</span>
                      </div>
                    )}
                    {edu.institution && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Institution</span>
                        <span className="admin-kv-value">{edu.institution}</span>
                      </div>
                    )}
                    {edu.graduationYear && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Graduation Year</span>
                        <span className="admin-kv-value">{edu.graduationYear}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="admin-muted-empty">No educational details submitted.</p>
                )}
              </div>

              <div className="admin-info-card">
                <div className="admin-info-card-title">
                  <Award size={16} className="admin-info-icon" />
                  <span>Certifications ({certifications.length})</span>
                </div>
                {certifications.length === 0 ? (
                  <p className="admin-muted-empty">No certifications listed in the application.</p>
                ) : (
                  <div className="admin-cert-list">
                    {certifications.map((cert, idx) => (
                      <div key={cert._id || idx} className="admin-cert-item">
                        <div className="admin-cert-main">
                          <div className="admin-cert-name">{cert.name || 'Certification'}</div>
                          {cert.issuingOrganization && (
                            <div className="admin-cert-org">{cert.issuingOrganization}</div>
                          )}
                          <div className="admin-cert-meta">
                            {cert.issueDate && <span>Issued: {cert.issueDate}</span>}
                            {cert.doesNotExpire ? (
                              <span>Does not expire</span>
                            ) : (
                              cert.expirationDate && <span>Expires: {cert.expirationDate}</span>
                            )}
                            {cert.credentialId && <span>Credential ID: {cert.credentialId}</span>}
                          </div>
                        </div>

                        <div className="admin-cert-actions">
                          {cert.credentialUrl && (
                            <a
                              href={cert.credentialUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="admin-doc-btn"
                            >
                              <ExternalLink size={14} />
                              <span>Verify Link</span>
                            </a>
                          )}
                          {cert.certificateFile?.url && (
                            <button
                              type="button"
                              className="admin-doc-btn primary"
                              onClick={() =>
                                handleViewDocument(cert.certificateFile, `${cert.name || 'Certificate'}.pdf`)
                              }
                            >
                              <Eye size={14} />
                              <span>View Document</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: EXPERIENCE & EXPERTISE */}
          {activeTab === 'experience' && (
            <div className="admin-overview-stack">
              <div className="admin-overview-grid-2">
                {/* Professional Experience */}
                <div className="admin-info-card">
                  <div className="admin-info-card-title">
                    <Briefcase size={16} className="admin-info-icon" />
                    <span>Professional Experience</span>
                  </div>
                  {profInfo.currentRole || profInfo.organization || profInfo.yearsOfExperience || profInfo.linkedinUrl || profInfo.websiteUrl ? (
                    <div className="admin-kv-grid">
                      {profInfo.currentRole && (
                        <div className="admin-kv-item">
                          <span className="admin-kv-label">Current Role</span>
                          <span className="admin-kv-value">{profInfo.currentRole}</span>
                        </div>
                      )}
                      {profInfo.organization && (
                        <div className="admin-kv-item">
                          <span className="admin-kv-label">Organization</span>
                          <span className="admin-kv-value">{profInfo.organization}</span>
                        </div>
                      )}
                      {profInfo.yearsOfExperience && (
                        <div className="admin-kv-item">
                          <span className="admin-kv-label">Years of Experience</span>
                          <span className="admin-kv-value">{profInfo.yearsOfExperience}</span>
                        </div>
                      )}
                      {profInfo.linkedinUrl && (
                        <div className="admin-kv-item">
                          <span className="admin-kv-label">LinkedIn</span>
                          <a
                            href={profInfo.linkedinUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-inline-ext-link"
                          >
                            <LinkIcon size={13} />
                            <span>View LinkedIn Profile</span>
                          </a>
                        </div>
                      )}
                      {profInfo.websiteUrl && (
                        <div className="admin-kv-item">
                          <span className="admin-kv-label">Website</span>
                          <a
                            href={profInfo.websiteUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-inline-ext-link"
                          >
                            <Globe size={13} />
                            <span>{profInfo.websiteUrl}</span>
                          </a>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="admin-muted-empty">No professional experience details submitted.</p>
                  )}
                </div>

                {/* Teaching Experience */}
                <div className="admin-info-card">
                  <div className="admin-info-card-title">
                    <GraduationCap size={16} className="admin-info-icon" />
                    <span>Teaching Experience</span>
                  </div>
                  {teach.priorExperience || teach.targetStudentLevel || teachingStyles.length > 0 || teach.sampleVideoUrl ? (
                    <div className="admin-kv-grid">
                      {teach.priorExperience && (
                        <div className="admin-kv-item">
                          <span className="admin-kv-label">Prior Teaching Experience</span>
                          <span className="admin-kv-value">{teach.priorExperience}</span>
                        </div>
                      )}
                      {teach.targetStudentLevel && (
                        <div className="admin-kv-item">
                          <span className="admin-kv-label">Target Student Level</span>
                          <span className="admin-kv-value">{teach.targetStudentLevel}</span>
                        </div>
                      )}
                      {teachingStyles.length > 0 && (
                        <div className="admin-kv-item full">
                          <span className="admin-kv-label">Teaching Styles</span>
                          <div className="admin-skill-chips" style={{ marginTop: '4px' }}>
                            {teachingStyles.map((st, idx) => (
                              <span key={`${st}-${idx}`} className="admin-skill-chip">
                                {st}
                              </span>
                            ))}
                            {teach.primaryTeachingStyleOther && (
                              <span className="admin-skill-chip">{teach.primaryTeachingStyleOther}</span>
                            )}
                          </div>
                        </div>
                      )}
                      {teach.sampleVideoUrl && (
                        <div className="admin-kv-item full">
                          <span className="admin-kv-label">Sample Teaching Video</span>
                          <a
                            href={teach.sampleVideoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="admin-inline-ext-link"
                          >
                            <Video size={14} />
                            <span>Open Sample Video</span>
                          </a>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="admin-muted-empty">No teaching experience details submitted.</p>
                  )}
                </div>
              </div>

              {/* Expertise & Proposed Course */}
              {(primaryCategory || skills.length > 0 || coursesExp.proposedCourseTitle || coursesExp.proposedCourseDesc || coursesExp.targetAudience) && (
                <div className="admin-info-card">
                  <div className="admin-info-card-title">
                    <Star size={16} className="admin-info-icon" />
                    <span>Courses &amp; Expertise</span>
                  </div>
                  <div className="admin-kv-grid">
                    {primaryCategory && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Primary Category</span>
                        <span className="admin-kv-value">{primaryCategory}</span>
                      </div>
                    )}
                    {coursesExp.proposedCourseTitle && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Proposed Course Title</span>
                        <span className="admin-kv-value">{coursesExp.proposedCourseTitle}</span>
                      </div>
                    )}
                    {coursesExp.targetAudience && (
                      <div className="admin-kv-item">
                        <span className="admin-kv-label">Target Audience</span>
                        <span className="admin-kv-value">{coursesExp.targetAudience}</span>
                      </div>
                    )}
                    {coursesExp.proposedCourseDesc && (
                      <div className="admin-kv-item full">
                        <span className="admin-kv-label">Proposed Course Description</span>
                        <p className="admin-bio-paragraph" style={{ marginTop: '4px' }}>
                          {coursesExp.proposedCourseDesc}
                        </p>
                      </div>
                    )}
                    {skills.length > 0 && (
                      <div className="admin-kv-item full">
                        <span className="admin-kv-label">Key Skills</span>
                        <div className="admin-skill-chips" style={{ marginTop: '4px' }}>
                          {skills.map((skill, idx) => (
                            <span key={`${skill}-${idx}`} className="admin-skill-chip">
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: DOCUMENTS */}
          {activeTab === 'documents' && (
            <div className="admin-overview-stack">
              {!hasAnyDocuments ? (
                <div className="admin-info-card">
                  <p className="admin-muted-empty">No supporting documents were uploaded with this application.</p>
                </div>
              ) : (
                <>
                  {hasResume && (
                    <div className="admin-info-card">
                      <div className="admin-info-card-title">
                        <FileText size={16} className="admin-info-icon" />
                        <span>Resume / Curriculum Vitae</span>
                      </div>
                      <div className="admin-doc-row">
                        <div className="admin-doc-meta-left">
                          <div className="admin-doc-icon-box">
                            <FileText size={18} />
                          </div>
                          <div>
                            <div className="admin-doc-name">
                              {docs.resume.originalName || 'Applicant Resume'}
                            </div>
                            <div className="admin-doc-sub">
                              {[
                                docs.resume.mimeType === 'application/pdf' || /\.pdf$/i.test(docs.resume.url || '') ? 'PDF Document' : 'Document',
                                formatFileSize(docs.resume.size)
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        </div>

                        <div className="admin-doc-actions">
                          <button
                            type="button"
                            className="admin-doc-btn primary"
                            onClick={() => handleViewDocument(docs.resume, 'Resume.pdf')}
                          >
                            <Eye size={14} />
                            <span>View Document</span>
                          </button>
                          <button
                            type="button"
                            className="admin-doc-btn"
                            onClick={() => handleDownloadDocument(docs.resume, 'Resume.pdf')}
                          >
                            <Download size={14} />
                            <span>Download</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {certDocuments.length > 0 && (
                    <div className="admin-info-card">
                      <div className="admin-info-card-title">
                        <Award size={16} className="admin-info-icon" />
                        <span>Uploaded Certificates ({certDocuments.length})</span>
                      </div>
                      <div className="admin-doc-list">
                        {certDocuments.map((cert, idx) => (
                          <div key={cert._id || idx} className="admin-doc-row">
                            <div className="admin-doc-meta-left">
                              <div className="admin-doc-icon-box">
                                <Award size={18} />
                              </div>
                              <div>
                                <div className="admin-doc-name">
                                  {cert.certificateFile.originalName || cert.name || 'Certificate'}
                                </div>
                                <div className="admin-doc-sub">
                                  {[
                                    cert.name,
                                    cert.issuingOrganization,
                                    formatFileSize(cert.certificateFile.size)
                                  ]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </div>
                              </div>
                            </div>

                            <div className="admin-doc-actions">
                              <button
                                type="button"
                                className="admin-doc-btn primary"
                                onClick={() =>
                                  handleViewDocument(cert.certificateFile, `${cert.name || 'Certificate'}.pdf`)
                                }
                              >
                                <Eye size={14} />
                                <span>View Document</span>
                              </button>
                              <button
                                type="button"
                                className="admin-doc-btn"
                                onClick={() =>
                                  handleDownloadDocument(cert.certificateFile, `${cert.name || 'Certificate'}.pdf`)
                                }
                              >
                                <Download size={14} />
                                <span>Download</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {(docs.idDocumentRef || docs.additionalNotes) && (
                    <div className="admin-info-card">
                      <div className="admin-info-card-title">
                        <FileText size={16} className="admin-info-icon" />
                        <span>Additional Verification Details</span>
                      </div>
                      <div className="admin-kv-grid">
                        {docs.idDocumentRef && (
                          <div className="admin-kv-item">
                            <span className="admin-kv-label">ID Document Reference</span>
                            <span className="admin-kv-value">{docs.idDocumentRef}</span>
                          </div>
                        )}
                        {docs.additionalNotes && (
                          <div className="admin-kv-item full">
                            <span className="admin-kv-label">Additional Notes from Applicant</span>
                            <p className="admin-bio-paragraph" style={{ marginTop: '4px' }}>
                              {docs.additionalNotes}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 5: ACTIVITY LOG */}
          {activeTab === 'activity' && (
            <div className="admin-overview-stack">
              <div className="admin-info-card">
                <div className="admin-info-card-title">
                  <Clock size={16} className="admin-info-icon" />
                  <span>Application &amp; Account Activity Log</span>
                </div>
                {(!application?.activityLog || application.activityLog.length === 0) ? (
                  <p className="admin-muted-empty">No activity entries recorded yet.</p>
                ) : (
                  <div className="admin-timeline-list">
                    {application.activityLog.map((entry, idx) => (
                      <div key={entry._id || idx} className="admin-timeline-row">
                        <div className="admin-timeline-dot" />
                        <div className="admin-timeline-content">
                          <div className="admin-timeline-top">
                            <span className="admin-timeline-action">{entry.action}</span>
                            <span className="admin-timeline-time">{formatDateTime(entry.createdAt)}</span>
                          </div>
                          {entry.details && <div className="admin-timeline-details">{entry.details}</div>}
                          <div className="admin-timeline-actor">By {entry.actorName || 'System'}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {Array.isArray(application?.emailNotifications) && application.emailNotifications.length > 0 && (
                <div className="admin-info-card">
                  <div className="admin-info-card-title">
                    <Mail size={16} className="admin-info-icon" />
                    <span>Email Notification History</span>
                  </div>
                  <div className="admin-timeline-list">
                    {application.emailNotifications.map((item, idx) => (
                      <div key={item._id || idx} className="admin-timeline-row">
                        <div className={`admin-timeline-dot ${item.status === 'sent' ? 'success' : 'error'}`} />
                        <div className="admin-timeline-content">
                          <div className="admin-timeline-top">
                            <span className="admin-timeline-action">{item.subject}</span>
                            <span className={`admin-email-status-pill ${item.status}`}>
                              {item.status === 'sent' ? 'Delivered' : 'Failed'}
                            </span>
                          </div>
                          <div className="admin-timeline-details">
                            To: {item.recipient} · {formatDateTime(item.sentAt)}
                          </div>
                          {item.error && (
                            <div className="admin-email-error-text">{item.error}</div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Decision Action Footer (Instructor Applications Review Only) */}
        {mode === 'application' && (
          <div className="admin-review-actions-footer">
            <button
              type="button"
              className="admin-btn-warning"
              onClick={() => {
                setChangesInstructions(application?.changesRequestedReason || '');
                setChangesModalOpen(true);
              }}
              disabled={actionBusy}
            >
              <Edit3 size={15} />
              <span>Request Changes</span>
            </button>

            <div className="admin-review-actions-right">
              <button
                type="button"
                className="admin-btn-reject"
                onClick={() => setRejectModalOpen(true)}
                disabled={actionBusy}
              >
                <XCircle size={15} />
                <span>Reject</span>
              </button>

              <button
                type="button"
                className="admin-btn-approve"
                onClick={() => setConfirmApproveOpen(true)}
                disabled={actionBusy}
              >
                <CheckCircle2 size={15} />
                <span>Approve Application</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Approve Confirmation Dialog */}
      {confirmApproveOpen && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" onClick={() => setConfirmApproveOpen(false)}>
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Approve Instructor Application</h2>
              <button type="button" className="admin-modal-close" onClick={() => setConfirmApproveOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p className="admin-dialog-desc">
                Approve <strong>{instructor?.fullName}</strong> as an instructor? They will gain access to the Instructor Dashboard, appear in the Instructor section, and receive an approval notification email at <strong>{instructor?.email}</strong>.
              </p>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setConfirmApproveOpen(false)}>
                  Cancel
                </button>
                <button type="button" className="admin-btn-approve" onClick={handleApprove} disabled={actionBusy}>
                  <CheckCircle2 size={15} />
                  <span>{actionBusy ? 'Approving...' : 'Confirm Approval'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Reject Confirmation Dialog */}
      {rejectModalOpen && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" onClick={() => setRejectModalOpen(false)}>
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Reject Application</h2>
              <button type="button" className="admin-modal-close" onClick={() => setRejectModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form className="admin-modal-body" onSubmit={handleReject}>
              <p className="admin-dialog-desc">
                Are you sure you want to reject <strong>{instructor?.fullName}</strong>&apos;s application? This will remove it from active applications and send a rejection notification email.
              </p>
              <div className="admin-form-group">
                <label htmlFor="reject-reason-input" className="admin-form-label">
                  Rejection Reason (Optional)
                </label>
                <textarea
                  id="reject-reason-input"
                  className="admin-form-textarea"
                  rows={3}
                  placeholder="Provide clear feedback for the applicant (optional)..."
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                />
              </div>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setRejectModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn-reject" disabled={actionBusy}>
                  <XCircle size={15} />
                  <span>{actionBusy ? 'Rejecting...' : 'Confirm Rejection'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Request Changes Modal (Mandatory Instructions) */}
      {changesModalOpen && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" onClick={() => setChangesModalOpen(false)}>
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Request Application Changes</h2>
              <button type="button" className="admin-modal-close" onClick={() => setChangesModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form className="admin-modal-body" onSubmit={handleRequestChanges}>
              <p className="admin-dialog-desc">
                Specify the exact updates or corrections <strong>{instructor?.fullName}</strong> must make before resubmitting.
              </p>
              <div className="admin-form-group">
                <label htmlFor="changes-instructions-input" className="admin-form-label">
                  Required Changes *
                </label>
                <textarea
                  id="changes-instructions-input"
                  className="admin-form-textarea"
                  rows={4}
                  placeholder="Describe what needs to be updated (e.g., upload updated resume, clarify teaching background)..."
                  value={changesInstructions}
                  onChange={(e) => setChangesInstructions(e.target.value)}
                  required
                />
              </div>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setChangesModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn-warning" disabled={actionBusy || !changesInstructions.trim()}>
                  <Send size={14} />
                  <span>{actionBusy ? 'Sending...' : 'Send Change Request'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Send Message to Instructor Modal */}
      {messageModalOpen && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" onClick={() => setMessageModalOpen(false)}>
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Send Message to {instructor?.fullName}</h2>
              <button type="button" className="admin-modal-close" onClick={() => setMessageModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form className="admin-modal-body" onSubmit={handleSendMessage}>
              <div className="admin-form-group">
                <label htmlFor="msg-subject-input" className="admin-form-label">Subject (Optional)</label>
                <input
                  id="msg-subject-input"
                  type="text"
                  className="admin-form-input"
                  placeholder="e.g., Course quality feedback or platform update"
                  value={msgSubject}
                  onChange={(e) => setMsgSubject(e.target.value)}
                />
              </div>
              <div className="admin-form-group">
                <label htmlFor="msg-body-input" className="admin-form-label">Message *</label>
                <textarea
                  id="msg-body-input"
                  className="admin-form-textarea"
                  rows={4}
                  placeholder="Write your administrative message to this instructor..."
                  value={msgBody}
                  onChange={(e) => setMsgBody(e.target.value)}
                  required
                />
              </div>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setMessageModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn-approve" disabled={msgSending || !msgBody.trim()}>
                  <Send size={14} />
                  <span>{msgSending ? 'Sending...' : 'Send Message'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pause Instructor Confirmation Modal */}
      {pauseModalOpen && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" onClick={() => setPauseModalOpen(false)}>
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Pause Instructor Account</h2>
              <button type="button" className="admin-modal-close" onClick={() => setPauseModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form className="admin-modal-body" onSubmit={handlePauseAccount}>
              <div className="admin-dialog-warning-box">
                <AlertTriangle size={18} />
                <span>
                  Pausing <strong>{instructor?.fullName}</strong> will immediately block them from accessing the Instructor Dashboard. Their courses, profile, and documents remain preserved.
                </span>
              </div>
              <div className="admin-form-group">
                <label htmlFor="pause-reason-input" className="admin-form-label">Reason (Optional)</label>
                <textarea
                  id="pause-reason-input"
                  className="admin-form-textarea"
                  rows={3}
                  placeholder="Internal note or reason for pausing account..."
                  value={pauseReason}
                  onChange={(e) => setPauseReason(e.target.value)}
                />
              </div>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setPauseModalOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="admin-btn-warning" disabled={actionBusy}>
                  <PauseCircle size={15} />
                  <span>{actionBusy ? 'Pausing...' : 'Confirm Pause'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resume Instructor Confirmation Modal */}
      {resumeModalOpen && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" onClick={() => setResumeModalOpen(false)}>
          <div className="admin-modal-card admin-ann-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Resume Instructor Account</h2>
              <button type="button" className="admin-modal-close" onClick={() => setResumeModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p className="admin-dialog-desc">
                Resume <strong>{instructor?.fullName}</strong>&apos;s instructor account? They will regain full access to their Instructor Dashboard immediately.
              </p>
              <div className="admin-modal-footer-actions">
                <button type="button" className="admin-btn-cancel" onClick={() => setResumeModalOpen(false)}>
                  Cancel
                </button>
                <button type="button" className="admin-btn-approve" onClick={handleResumeAccount} disabled={actionBusy}>
                  <PlayCircle size={15} />
                  <span>{actionBusy ? 'Resuming...' : 'Confirm Resume'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Document Viewer Modal */}
      {docPreview.open && (
        <div className="admin-modal-overlay" role="dialog" aria-modal="true" onClick={handleClosePreview}>
          <div className="admin-modal-card admin-doc-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <div className="admin-doc-preview-title-wrap">
                <FileText size={17} />
                <h2 className="admin-modal-title">{docPreview.title}</h2>
              </div>
              <div className="admin-doc-preview-header-actions">
                {docPreview.blobUrl && (
                  <a
                    href={docPreview.blobUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="admin-doc-btn"
                  >
                    <ExternalLink size={14} />
                    <span>Open in Tab</span>
                  </a>
                )}
                <button
                  type="button"
                  className="admin-doc-btn primary"
                  onClick={() =>
                    handleDownloadDocument(
                      { url: docPreview.rawUrl, originalName: docPreview.originalName },
                      docPreview.originalName
                    )
                  }
                >
                  <Download size={14} />
                  <span>Download</span>
                </button>
                <button type="button" className="admin-modal-close" onClick={handleClosePreview} aria-label="Close document viewer">
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="admin-doc-preview-body">
              {docPreview.loading ? (
                <div className="admin-detail-state-card">
                  <Loader2 size={24} className="animate-spin" />
                  <span>Loading document...</span>
                </div>
              ) : docPreview.error ? (
                <div className="admin-doc-preview-fallback">
                  <AlertTriangle size={28} />
                  <p>{docPreview.error}</p>
                  <button
                    type="button"
                    className="admin-doc-btn primary"
                    onClick={() =>
                      handleDownloadDocument(
                        { url: docPreview.rawUrl, originalName: docPreview.originalName },
                        docPreview.originalName
                      )
                    }
                  >
                    <Download size={14} />
                    <span>Download Document</span>
                  </button>
                </div>
              ) : docPreview.mimeType.startsWith('image/') ? (
                <img
                  src={docPreview.blobUrl}
                  alt={docPreview.title}
                  className="admin-doc-preview-img"
                />
              ) : docPreview.mimeType.includes('pdf') ? (
                <iframe
                  src={docPreview.blobUrl}
                  title={docPreview.title}
                  className="admin-doc-preview-iframe"
                />
              ) : (
                <div className="admin-doc-preview-fallback">
                  <FileText size={32} />
                  <p>Inline preview is not supported for this file format ({docPreview.mimeType || 'document'}).</p>
                  <button
                    type="button"
                    className="admin-doc-btn primary"
                    onClick={() =>
                      handleDownloadDocument(
                        { url: docPreview.rawUrl, originalName: docPreview.originalName },
                        docPreview.originalName
                      )
                    }
                  >
                    <Download size={14} />
                    <span>Download {docPreview.originalName}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
