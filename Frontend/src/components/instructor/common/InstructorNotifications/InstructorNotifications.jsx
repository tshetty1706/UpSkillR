import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, MessageSquare, Mail, BookOpen, Maximize2, Minimize2, X, CheckCheck } from 'lucide-react';
import './InstructorNotifications.css';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const NOTIFICATION_ROUTE_MAP = {
  COURSE_QUESTION: 'inquiries',
  NEW_QUESTION: 'inquiries',
  course_enquiry: 'inquiries',
  admin_message: 'admin-messages',
  NEW_REVIEW: 'analytics',
  COURSE_REVIEW: 'analytics'
};

const getNotificationIcon = (type) => {
  if (type === 'COURSE_QUESTION' || type === 'NEW_QUESTION' || type === 'course_enquiry') {
    return <MessageSquare size={15} />;
  }
  if (type === 'admin_message') {
    return <Mail size={15} />;
  }
  return <BookOpen size={15} />;
};

export const InstructorNotifications = ({ onNavigate }) => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [visibleUnreadLimit, setVisibleUnreadLimit] = useState(10);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const containerRef = useRef(null);

  const fetchNotifications = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const token = localStorage.getItem('token');
      const res = await fetch(`${API_BASE}/courses/instructor/notifications`, {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        credentials: 'include'
      });
      if (!res.ok) throw new Error('Failed to load notifications');
      const data = await res.json();
      const list = Array.isArray(data.notifications) ? data.notifications : [];
      setNotifications(list);
      setUnreadCount(typeof data.unreadCount === 'number' ? data.unreadCount : list.filter((n) => !n.isRead).length);
    } catch (err) {
      setError(err.message || 'Unable to load notifications');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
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
        setIsExpanded(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleNotificationClick = async (notif) => {
    if (!notif.isRead) {
      setNotifications((prev) => prev.map((n) => (n._id === notif._id ? { ...n, isRead: true } : n)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
      try {
        const token = localStorage.getItem('token');
        await fetch(`${API_BASE}/courses/instructor/notifications/${notif._id}/read`, {
          method: 'PATCH',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {})
          },
          credentials: 'include'
        });
      } catch {
        // Keep optimistic UI; next fetch reconciles
      }
    }

    const targetTab = NOTIFICATION_ROUTE_MAP[notif.type] || (notif.section === 'qa' ? 'inquiries' : 'dashboard');
    setIsOpen(false);
    setIsExpanded(false);
    if (onNavigate) {
      onNavigate(targetTab, notif.courseId || null);
    }
  };

  const compactList = notifications.slice(0, 3);
  const unreadList = notifications.filter((n) => !n.isRead);
  const expandedList = unreadList.slice(0, visibleUnreadLimit);
  const hasMoreUnread = unreadList.length > visibleUnreadLimit;

  return (
    <div className="instructor-notif-wrapper" ref={containerRef}>
      <button
        type="button"
        className="instructor-notif-bell-btn"
        onClick={() => {
          setIsOpen((prev) => !prev);
          if (!isOpen) fetchNotifications();
        }}
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={isOpen}
      >
        <Bell size={18} />
        {unreadCount > 0 && (
          <span className="instructor-notif-badge">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {isOpen && !isExpanded && (
        <div className="instructor-notif-dropdown" role="dialog" aria-label="Recent notifications">
          <div className="instructor-notif-header">
            <span className="instructor-notif-title">Notifications</span>
            <button
              type="button"
              className="instructor-notif-expand-btn"
              onClick={() => {
                setIsExpanded(true);
                setIsOpen(false);
                setVisibleUnreadLimit(10);
              }}
              title="Expand notifications"
            >
              <Maximize2 size={14} />
              <span>Expand</span>
            </button>
          </div>

          {loading && notifications.length === 0 ? (
            <div className="instructor-notif-empty">Loading notifications...</div>
          ) : error ? (
            <div className="instructor-notif-empty">{error}</div>
          ) : compactList.length === 0 ? (
            <div className="instructor-notif-empty">No notifications yet.</div>
          ) : (
            <ul className="instructor-notif-list">
              {compactList.map((notif) => (
                <li key={notif._id}>
                  <button
                    type="button"
                    className={`instructor-notif-item ${notif.isRead ? 'read' : 'unread'}`}
                    onClick={() => handleNotificationClick(notif)}
                  >
                    <span className="instructor-notif-item-icon">{getNotificationIcon(notif.type)}</span>
                    <div className="instructor-notif-item-body">
                      <div className="instructor-notif-item-title">{notif.title}</div>
                      <div className="instructor-notif-item-msg">{notif.message}</div>
                      <div className="instructor-notif-item-meta">
                        {notif.courseTitle && <span>{notif.courseTitle}</span>}
                        <span>{new Date(notif.createdAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                    {!notif.isRead && <span className="instructor-notif-dot" aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {isExpanded && (
        <div className="instructor-notif-modal-backdrop" role="dialog" aria-modal="true" aria-label="All unread notifications">
          <div className="instructor-notif-modal">
            <div className="instructor-notif-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Bell size={16} />
                <span className="instructor-notif-title">Unread Notifications ({unreadList.length})</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="instructor-notif-expand-btn"
                  onClick={() => {
                    setIsExpanded(false);
                    setIsOpen(true);
                  }}
                >
                  <Minimize2 size={14} />
                  <span>Compact</span>
                </button>
                <button
                  type="button"
                  className="instructor-notif-close-btn"
                  onClick={() => setIsExpanded(false)}
                  aria-label="Close notifications"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {expandedList.length === 0 ? (
              <div className="instructor-notif-empty">
                <CheckCheck size={20} style={{ marginBottom: '6px' }} />
                <div>You're all caught up! No unread notifications.</div>
              </div>
            ) : (
              <>
                <ul className="instructor-notif-list instructor-notif-list-expanded">
                  {expandedList.map((notif) => (
                    <li key={notif._id}>
                      <button
                        type="button"
                        className="instructor-notif-item unread"
                        onClick={() => handleNotificationClick(notif)}
                      >
                        <span className="instructor-notif-item-icon">{getNotificationIcon(notif.type)}</span>
                        <div className="instructor-notif-item-body">
                          <div className="instructor-notif-item-title">{notif.title}</div>
                          <div className="instructor-notif-item-msg">{notif.message}</div>
                          <div className="instructor-notif-item-meta">
                            {notif.courseTitle && <span>{notif.courseTitle}</span>}
                            <span>{new Date(notif.createdAt).toLocaleString()}</span>
                          </div>
                        </div>
                        <span className="instructor-notif-dot" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                {hasMoreUnread && (
                  <div className="instructor-notif-footer">
                    <button
                      type="button"
                      className="instructor-notif-load-more"
                      onClick={() => setVisibleUnreadLimit((prev) => prev + 10)}
                    >
                      Load More ({unreadList.length - visibleUnreadLimit} remaining)
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
