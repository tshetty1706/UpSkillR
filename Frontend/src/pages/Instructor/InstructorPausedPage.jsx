import React, { useState } from 'react';
import { ShieldAlert, Home, LogOut, BookOpen, Send, CheckCircle2, AlertCircle } from 'lucide-react';
import { API_BASE } from '../../config/api';
import '../../components/instructor/dashboard/InstructorDashboardOverview/InstructorDashboardOverview.css';

export function InstructorPausedPage({ onLogout }) {
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const navigateHome = () => {
    window.history.pushState({}, '', '/');
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/' } }));
  };

  const handleSubmitMessage = async (e) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      setFeedback({ type: 'error', text: 'Please enter both a subject and a message.' });
      return;
    }

    setSending(true);
    setFeedback({ type: '', text: '' });
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/instructor/application/contact-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        credentials: 'include',
        body: JSON.stringify({
          subject: subject.trim(),
          message: message.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback({ type: 'error', text: data.message || 'Failed to send message.' });
        return;
      }
      setSubject('');
      setMessage('');
      setFeedback({
        type: 'success',
        text: data.message || 'Your message has been sent to the administrator.'
      });
    } catch (err) {
      setFeedback({ type: 'error', text: 'Network error while sending message.' });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="instructor-paused-gate">
      <div className="instructor-paused-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px', color: 'var(--brand-primary)', fontWeight: 700, fontSize: '1rem' }}>
          <BookOpen size={20} />
          <span>UpSkillR</span>
        </div>

        <div className="instructor-paused-icon">
          <ShieldAlert size={34} />
        </div>

        <h1>Your Instructor Account Has Been Paused</h1>
        <p>
          Your instructor account has temporarily been paused by the administrator. Please contact the admin for further assistance.
        </p>

        {/* Contact Admin Form */}
        <form
          onSubmit={handleSubmitMessage}
          style={{
            width: '100%',
            textAlign: 'left',
            marginTop: '8px',
            paddingTop: '16px',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            flexDirection: 'column',
            gap: '12px'
          }}
        >
          <div style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-primary)' }}>
            Contact Administrator
          </div>

          {feedback.text && (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '8px',
                fontSize: '0.85rem',
                backgroundColor: feedback.type === 'success' ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                border: `1px solid ${feedback.type === 'success' ? 'rgba(34, 197, 94, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                color: feedback.type === 'success' ? '#16a34a' : '#ef4444'
              }}
            >
              {feedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="paused-contact-subject" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Subject
            </label>
            <input
              id="paused-contact-subject"
              type="text"
              placeholder="Enter subject..."
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                backgroundColor: 'var(--background)',
                color: 'var(--text-primary)',
                fontSize: '0.9rem'
              }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label htmlFor="paused-contact-message" style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Message
            </label>
            <textarea
              id="paused-contact-message"
              rows={3}
              placeholder="Write your message to the administrator..."
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: '8px',
                border: '1px solid var(--border)',
                backgroundColor: 'var(--background)',
                color: 'var(--text-primary)',
                fontSize: '0.9rem',
                resize: 'vertical'
              }}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={sending}
            style={{ alignSelf: 'flex-end' }}
          >
            <Send size={15} />
            <span>{sending ? 'Sending...' : 'Send Message'}</span>
          </button>
        </form>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', marginTop: '6px' }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={navigateHome}
          >
            <Home size={16} />
            <span>Back to Home</span>
          </button>

          {onLogout && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={onLogout}
            >
              <LogOut size={16} />
              <span>Log Out</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
