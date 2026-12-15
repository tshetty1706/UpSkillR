import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, MessageSquare, Mail, BookOpen, ExternalLink } from 'lucide-react';
import './InstructorNotifications.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const NOTIFICATION_ROUTE_MAP = {
  COURSE_QUESTION: 'inquiries',
  NEW_QUESTION: 'inquiries',
  course_enquiry: 'inquiries',
  admin_message: 'admin-messages',
  ADMIN_MESSAGE: 'admin-messages',
  NEW_REVIEW: 'analytics',
  COURSE_REVIEW: 'analytics'
};

const getNotificationIcon = (type) => {
  if (type === 'COURSE_QUESTION' || type === 'NEW_QUESTION' || type === 'course_enquiry') {
    return <MessageSquare size={16} />;
  }
  if (type === 'admin_message') {
    return <Mail size={16} />;
  }
  return <BookOpen size={16} />;
};

const formatRelativeTime = (dateString) => {
  if (!dateString) return '';
  const now = new Date();
  const past = new Date(dateString);
  const diffSec = Math.max(0, Math.floor((now - past) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
  return past.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export const InstructorNotifications = ({ onNavigate }) => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const containerRef = useRef(null);

  const fetchNotifications = useCallback(async (markReadAfter = false) => {
    try {
      setLoading(true);
      setError(null);
      const token = sessionStorage.getItem('upskillr_token') || localStorage.getItem('token');
      if (!token) return;
      const res = await fetch(`${API_BASE}/api/courses/instructor/notifications`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Failed to load notifications');
      const data = await res.json();
      const list = Array.isArray(data.notifications) ? data.notifications : [];
      setNotifications(list);
      if (markReadAfter) {
        setUnreadCount(0);
      } else {
        setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : list.filter((n) => !n.isRead).length);
      }
    } catch (err) {
      setError(err.message || 'Unable to load notifications');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications(false);
  }, [fetchNotifications]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const isInboxMessage = (notif) => {
    const type = String(notif?.type || '').toLowerCase();
    return (
      type === 'admin_message' ||
      notif?.section === 'admin-messages' ||
      String(notif?.link || '').includes('admin-messages') ||
      String(notif?.link || '').includes('inbox')
    );
  };

  const handleNotificationClick = (notif) => {
    const targetTab = isInboxMessage(notif)
      ? 'admin-messages'
      : NOTIFICATION_ROUTE_MAP[notif.type] || (notif.section === 'qa' ? 'inquiries' : 'dashboard');
    setIsOpen(false);
    if (onNavigate) {
      onNavigate(targetTab, notif.courseId || null);
    }
  };

  const markAllAsReadOnView = async () => {
    const prevCount = unreadCount;
    const prevNotifications = notifications;
    setUnreadCount(0);
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      const token = sessionStorage.getItem('upskillr_token') || localStorage.getItem('token');
      if (!token) return;
      const res = await fetch(`${API_BASE}/api/courses/instructor/notifications/read-all`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include'
      });
      if (!res.ok) {
        setUnreadCount(prevCount);
        setNotifications(prevNotifications);
      }
    } catch {
      setUnreadCount(prevCount);
      setNotifications(prevNotifications);
    }
  };

  return (
    <div className="instructor-notif-wrapper" ref={containerRef}>
      <button
        type="button"
        className="instructor-notif-bell-btn"
        onClick={() => {
          const nextOpen = !isOpen;
          setIsOpen(nextOpen);
          if (nextOpen) {
            markAllAsReadOnView();
            fetchNotifications(true);
          }
        }}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} new)` : ''}`}
        aria-expanded={isOpen}
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="instructor-notif-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {isOpen && (
        <div className="instructor-notif-dropdown" role="dialog" aria-label="Notifications">
          <div className="instructor-notif-header">
            <span className="instructor-notif-title">Notifications</span>
          </div>

          {loading && notifications.length === 0 ? (
            <div className="instructor-notif-empty">Loading notifications...</div>
          ) : error ? (
            <div className="instructor-notif-empty">{error}</div>
          ) : notifications.length === 0 ? (
            <div className="instructor-notif-empty">No notifications yet.</div>
          ) : (
            <ul className="instructor-notif-list">
              {notifications.map((notif) => (
                <li key={notif._id}>
                  <button
                    type="button"
                    className="instructor-notif-item"
                    onClick={() => handleNotificationClick(notif)}
                  >
                    <span className="instructor-notif-item-icon">{getNotificationIcon(notif.type)}</span>
                    <div className="instructor-notif-item-body">
                      <div className="instructor-notif-item-title">{notif.title}</div>
                      {notif.message && (
                        <div className="instructor-notif-item-msg">{notif.message}</div>
                      )}
                      {(isInboxMessage(notif) ||
                        notif.type === 'COURSE_QUESTION' ||
                        notif.type === 'NEW_QUESTION' ||
                        notif.type === 'course_enquiry' ||
                        notif.section === 'qa') && (
                          <span
                            className="instructor-notif-open-link"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              marginTop: '4px',
                              fontSize: '11px',
                              fontWeight: 600,
                              color: 'var(--primary, #16a34a)'
                            }}
                          >
                            Open <ExternalLink size={11} />
                          </span>
                        )}

                    </div>
                    <span className="instructor-notif-item-time">
                      {formatRelativeTime(notif.createdAt)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

