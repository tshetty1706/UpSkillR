import React, { useState, useEffect } from 'react';
import { InstructorLayout } from '../../components/instructor/common/InstructorLayout/InstructorLayout';
import { InstructorSidebar } from '../../components/instructor/common/InstructorSidebar/InstructorSidebar';
import { InstructorDashboardOverview } from '../../components/instructor/dashboard/InstructorDashboardOverview/InstructorDashboardOverview';
import { MyCourses } from '../../components/instructor/courses/MyCourses/MyCourses';
import { CourseManager } from '../../components/instructor/courses/CourseManager/CourseManager';
import { CourseCreationFlow } from '../../components/instructor/courses/courseCreation/CourseCreationFlow';
import { DedicatedContentEditorPage } from '../../components/instructor/courses/CourseManager/CourseModules/DedicatedEditor/DedicatedContentEditorPage';
import { InstructorQuestionsManager } from '../../components/instructor/questions/InstructorQuestionsManager';
import { InstructorProfile } from '../../components/instructor/profile/InstructorProfile/InstructorProfile';
import { InstructorAnalytics } from '../../components/instructor/analytics/InstructorAnalytics/InstructorAnalytics';
import { InstructorIssuesView } from '../../components/instructor/issues/InstructorIssuesView';
import { Mail, CheckCheck, ShieldAlert, LogOut } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { API_BASE } from '../../config/api';

export const InstructorDashboard = ({ user, onLogout }) => {
  const { toast } = useToast();
  const getInitialRoute = () => {
    const path = window.location.pathname;
    const queryAssessmentId = new URLSearchParams(window.location.search).get('assessmentId');

    // Dedicated Content Editor standalone routes (match specific sub-routes before /content fallback)
    const assessmentsMatch = path.match(/\/instructor\/courses\/([a-f0-9]{24})\/(?:content\/)?assessments(?:\/([a-f0-9]{24}))?(?:\/|$)/i);
    if (assessmentsMatch) {
      return {
        tab: 'content-assessments',
        courseId: assessmentsMatch[1],
        assessmentId: assessmentsMatch[2] || queryAssessmentId || null
      };
    }
    const resourcesMatch = path.match(/\/instructor\/courses\/([a-f0-9]{24})\/content\/resources(?:\/|$)/i);
    if (resourcesMatch) {
      return { tab: 'content-resources', courseId: resourcesMatch[1] };
    }
    const modulesMatch = path.match(/\/instructor\/courses\/([a-f0-9]{24})\/content(?:\/modules)?(?:\/|$)/i);
    if (modulesMatch) {
      return { tab: 'content-modules', courseId: modulesMatch[1] };
    }

    const workspaceMatch = path.match(/\/instructor\/courses\/([a-f0-9]{24})\/workspace/i);
    if (workspaceMatch) {
      return { tab: 'manage-course', courseId: workspaceMatch[1] };
    }
    if (path.startsWith('/instructor/courses/create')) {
      return { tab: 'create-course', courseId: null };
    }
    if (path.startsWith('/instructor/courses')) {
      return { tab: 'my-courses', courseId: null };
    }
    if (path.startsWith('/instructor/assessments')) {
      return { tab: 'assessments', courseId: null };
    }
    if (path.startsWith('/instructor/issues')) {
      return { tab: 'issues', courseId: null };
    }
    if (path.startsWith('/instructor/analytics')) {
      return { tab: 'analytics', courseId: null };
    }
    if (path.startsWith('/instructor/inquiries')) {
      return { tab: 'inquiries', courseId: null };
    }
    if (path.startsWith('/instructor/learners')) {
      return { tab: 'learners', courseId: null };
    }
    if (path.startsWith('/instructor/messages')) {
      return { tab: 'admin-messages', courseId: null };
    }
    if (path.startsWith('/instructor/profile')) {
      return { tab: 'profile', courseId: null };
    }
    return { tab: 'dashboard', courseId: null };
  };

  const initialRoute = getInitialRoute();
  const [activeTab, setActiveTab] = useState(initialRoute.tab);
  const [selectedCourseId, setSelectedCourseId] = useState(initialRoute.courseId);
  const [courses, setCourses] = useState([]);
  const [stats, setStats] = useState({
    totalCourses: 0,
    publishedCourses: 0,
    draftCourses: 0,
    totalLearners: 0,
    averageRating: null
  });
  const [loading, setLoading] = useState(true);
  const [adminMessages, setAdminMessages] = useState([]);
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [msgSending, setMsgSending] = useState(false);
  const [msgFeedback, setMsgFeedback] = useState({ type: '', text: '' });
  const [isPausedAccount, setIsPausedAccount] = useState(user?.accountStatus === 'paused');

  const handlePausedEnforcement = () => {
    setIsPausedAccount(true);
    try {
      const stored = sessionStorage.getItem('upskillr_user');
      if (stored) {
        const u = JSON.parse(stored);
        u.accountStatus = 'paused';
        sessionStorage.setItem('upskillr_user', JSON.stringify(u));
        window.dispatchEvent(new Event('upskillr_user_updated'));
      }
    } catch (_) {}
  };

  useEffect(() => {
    fetchInstructorData();
    fetchAdminMessages();

    const syncRouteFromPath = () => {
      const route = getInitialRoute();
      setActiveTab(route.tab);
      setSelectedCourseId(route.courseId);
    };

    window.addEventListener('popstate', syncRouteFromPath);
    window.addEventListener('upskillr_navigate', syncRouteFromPath);
    return () => {
      window.removeEventListener('popstate', syncRouteFromPath);
      window.removeEventListener('upskillr_navigate', syncRouteFromPath);
    };
  }, []);

  const fetchInstructorData = async () => {
    setLoading(true);
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(`${API_BASE}/courses/instructor/my-courses`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      if (response.status === 403 && data?.isPaused) {
        handlePausedEnforcement();
        return;
      }
      if (data.success) {
        setCourses(data.courses || []);
        setStats(
          data.stats || {
            totalCourses: 0,
            publishedCourses: 0,
            draftCourses: 0,
            totalLearners: 0,
            averageRating: null
          }
        );
      }
    } catch (err) {
      console.error('Failed to fetch instructor courses', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchAdminMessages = async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/instructor/application/messages`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.status === 403 && data?.isPaused) {
        handlePausedEnforcement();
        return;
      }
      if (data.success) {
        setAdminMessages(data.messages || []);
        setUnreadMessagesCount(data.unreadCount || 0);
      }
    } catch (err) {
      console.error('Failed to fetch admin messages', err);
    }
  };

  const handleMarkMessageRead = async (messageId) => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/instructor/application/messages/${messageId}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setAdminMessages((prev) =>
          prev.map((m) => (m._id === messageId ? { ...m, isReadByInstructor: true } : m))
        );
        setUnreadMessagesCount(data.unreadCount ?? 0);
      }
    } catch (_) {}
  };

  const handleMarkAllMessagesRead = async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/instructor/application/messages/read-all`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (data.success) {
        setAdminMessages((prev) => prev.map((m) => ({ ...m, isReadByInstructor: true })));
        setUnreadMessagesCount(0);
      }
    } catch (_) {}
  };

  const handleDeleteMessage = async (messageId) => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/instructor/application/messages/${messageId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAdminMessages((prev) => {
          const target = prev.find((m) => m._id === messageId);
          if (target && !target.isReadByInstructor) {
            setUnreadMessagesCount((c) => Math.max(0, c - 1));
          }
          return prev.filter((m) => m._id !== messageId);
        });
      }
    } catch (_) {}
  };

  const handleSendAdminMessage = async (e) => {
    e.preventDefault();
    const subject = msgSubject.trim();
    const message = msgBody.trim();
    if (!subject || !message) {
      setMsgFeedback({ type: 'error', text: 'Subject and message are required.' });
      return;
    }
    setMsgSending(true);
    setMsgFeedback({ type: '', text: '' });
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const res = await fetch(`${API_BASE}/instructor/application/contact-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ subject, message })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setMsgFeedback({ type: 'error', text: data.message || 'Failed to send message.' });
        return;
      }
      setMsgSubject('');
      setMsgBody('');
      setMsgFeedback({ type: 'success', text: 'Message sent to administrator.' });
      await fetchAdminMessages();
    } catch (_) {
      setMsgFeedback({ type: 'error', text: 'Network error while sending message.' });
    } finally {
      setMsgSending(false);
    }
  };

  const handleNavigate = (tab, courseId = null, options = null) => {
    setActiveTab(tab);
    if (courseId) {
      setSelectedCourseId(courseId);
    } else if (
      tab !== 'manage-course' &&
      tab !== 'content-modules' &&
      tab !== 'content-resources' &&
      tab !== 'content-assessments'
    ) {
      setSelectedCourseId(null);
    }

    let nextPath = '/instructor/dashboard';
    if (tab === 'manage-course' && courseId) {
      nextPath = `/instructor/courses/${courseId}/workspace`;
    } else if (tab === 'content-modules' && courseId) {
      nextPath = `/instructor/courses/${courseId}/content/modules`;
    } else if (tab === 'content-resources' && courseId) {
      nextPath = `/instructor/courses/${courseId}/content/resources`;
    } else if (tab === 'content-assessments' && courseId) {
      const targetAssessmentId = options?.assessmentId || null;
      nextPath = targetAssessmentId
        ? `/instructor/courses/${courseId}/content/assessments/${targetAssessmentId}`
        : `/instructor/courses/${courseId}/content/assessments`;
    } else if (tab === 'my-courses') {
      nextPath = '/instructor/courses';
    } else if (tab === 'create-course') {
      nextPath = '/instructor/courses/create';
    } else if (tab === 'assessments') {
      nextPath = '/instructor/assessments';
    } else if (tab === 'issues') {
      nextPath = '/instructor/issues';
    } else if (tab === 'analytics') {
      nextPath = '/instructor/analytics';
    } else if (tab === 'inquiries') {
      nextPath = courseId ? `/instructor/inquiries?courseId=${courseId}` : '/instructor/inquiries';
    } else if (tab === 'learners') {
      nextPath = '/instructor/learners';
    } else if (tab === 'admin-messages') {
      nextPath = '/instructor/messages';
    } else if (tab === 'profile') {
      nextPath = '/instructor/profile';
    } else if (tab === 'dashboard') {
      nextPath = '/instructor/dashboard';
    }

    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: nextPath } }));
  };

  const handleUpdateCourse = (updatedCourse) => {
    setCourses((prevCourses) => {
      const updatedList = prevCourses.map((c) => {
        if (c._id === updatedCourse._id) {
          return { ...c, ...updatedCourse, learnersCount: c.learnersCount || 0 };
        }
        return c;
      });

      // Recalculate stats locally
      const totalCourses = updatedList.length;
      const publishedCourses = updatedList.filter((c) => c.status === 'published').length;
      const draftCourses = updatedList.filter((c) => c.status === 'draft').length;

      // Rating average
      const ratedCourses = updatedList.filter((c) => c.rating !== null && c.rating !== undefined);
      const averageRating = ratedCourses.length > 0
        ? ratedCourses.reduce((sum, c) => sum + c.rating, 0) / ratedCourses.length
        : null;

      setStats((prevStats) => ({
        ...prevStats,
        totalCourses,
        publishedCourses,
        draftCourses,
        averageRating: averageRating !== null ? Math.round(averageRating * 10) / 10 : null
      }));

      return updatedList;
    });
  };

  // Publish / Unpublish toggle
  const handlePublishToggle = async (courseId, currentStatus) => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const targetStatus = currentStatus === 'published' ? 'draft' : 'published';
      const response = await fetch(`${API_BASE}/courses/${courseId}/publish`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status: targetStatus })
      });
      const data = await response.json();
      if (response.status === 403 && data?.isPaused) {
        handlePausedEnforcement();
        return;
      }
      if (data.success) {
        toast.success(data.message);
        handleUpdateCourse(data.course);
      } else {
        // Show backend error (e.g. zero-lesson publish attempt)
        toast.error(data.message || 'Could not update course status.');
      }
    } catch (err) {
      toast.error('Error updating course status. Please try again.');
    }
  };

  const renderActiveTabContent = () => {
    switch (activeTab) {
      case 'dashboard':
        return (
          <InstructorDashboardOverview
            user={user}
            stats={stats}
            courses={courses}
            adminMessages={adminMessages}
            unreadMessagesCount={unreadMessagesCount}
            onMarkMessageRead={handleMarkMessageRead}
            onNavigate={handleNavigate}
          />
        );

      case 'my-courses':
        return (
          <MyCourses
            courses={courses}
            onNavigate={handleNavigate}
            onPublishToggle={handlePublishToggle}
          />
        );

      case 'manage-course':
        return (
          <CourseManager
            courseId={selectedCourseId}
            user={user}
            onBack={() => handleNavigate('my-courses')}
            onUpdateCourse={handleUpdateCourse}
            onPublishToggle={handlePublishToggle}
            onNavigate={handleNavigate}
          />
        );

      case 'create-course':
        return (
          <CourseCreationFlow
            user={user}
            onCancel={() => setActiveTab('my-courses')}
            onCourseCreated={() => {
              fetchInstructorData();
            }}
            onNavigate={handleNavigate}
          />
        );

      case 'issues':
        return <InstructorIssuesView onIssuesRead={() => window.dispatchEvent(new Event('upskillr_issues_read'))} />;

      case 'inquiries':
        return <InstructorQuestionsManager />;

      case 'analytics':
      case 'learners':
        return <InstructorAnalytics stats={stats} courses={courses} />;

      case 'admin-messages':
        return (
          <div className="instructor-admin-messages-page">
            <div className="section-card">
              <div className="section-card-header" style={{ flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <h1 className="section-card-title" style={{ fontSize: '1.35rem', margin: 0 }}>
                    Admin Messages
                  </h1>
                  <p className="section-card-subtitle" style={{ marginTop: '4px' }}>
                    Send messages to UpSkillR Admins and view official communications.
                  </p>
                </div>
                {unreadMessagesCount > 0 && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={handleMarkAllMessagesRead}
                  >
                    <CheckCheck size={15} />
                    <span>Mark All as Read</span>
                  </button>
                )}
              </div>

              <form onSubmit={handleSendAdminMessage} className="instructor-admin-msg-card" style={{ marginBottom: '16px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Subject"
                    value={msgSubject}
                    onChange={(e) => setMsgSubject(e.target.value)}
                    required
                  />
                  <textarea
                    className="form-input"
                    rows={3}
                    placeholder="Write your message to the administrator..."
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    required
                  />
                  {msgFeedback.text && (
                    <div style={{ fontSize: '13px', color: msgFeedback.type === 'error' ? '#ef4444' : '#10b981' }}>
                      {msgFeedback.text}
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" className="btn btn-primary btn-sm" disabled={msgSending}>
                      {msgSending ? 'Sending...' : 'Send Message'}
                    </button>
                  </div>
                </div>
              </form>
              {adminMessages.length === 0 ? (
                <div className="empty-dashboard-state">
                  <div className="empty-icon-box">
                    <Mail size={26} />
                  </div>
                  <h3>No Messages Yet</h3>
                  <p>Messages sent to you by the UpSkillR administrator will appear here.</p>
                </div>
              ) : (
                <div className="instructor-admin-msg-list">
                  {adminMessages.map((msg) => (
                    <div
                      key={msg._id}
                      className={`instructor-admin-msg-card ${msg.isReadByInstructor ? 'read' : 'unread'}`}
                    >
                      <div className="instructor-admin-msg-top">
                        <div className="instructor-admin-msg-badges">
                          <span className="instructor-admin-sender-badge">
                            {msg.senderRole === 'instructor'
                              ? 'Sent to Administrator'
                              : `Sent by ${msg.senderName || 'Administrator'}`}
                          </span>
                          {msg.senderRole === 'instructor' ? (
                            <span className="instructor-admin-sender-badge">
                              {msg.readAt ? 'Read by Admin' : 'Unread'}
                            </span>
                          ) : (
                            !msg.isReadByInstructor && (
                              <span className="instructor-admin-unread-pill">New</span>
                            )
                          )}
                        </div>
                        <span className="instructor-admin-msg-date">
                          {new Date(msg.createdAt).toLocaleString()}
                        </span>
                      </div>

                      {msg.subject && (
                        <h3 className="instructor-admin-msg-subject">{msg.subject}</h3>
                      )}
                      <p className="instructor-admin-msg-body">{msg.message}</p>

                      <div className="instructor-admin-msg-footer" style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        {!msg.isReadByInstructor && msg.senderRole !== 'instructor' && (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => handleMarkMessageRead(msg._id)}
                          >
                            Mark as Read
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => handleDeleteMessage(msg._id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );

      case 'profile':
        return <InstructorProfile user={user} />;

      default:
        return (
          <InstructorDashboardOverview
            user={user}
            stats={stats}
            courses={courses}
            adminMessages={adminMessages}
            unreadMessagesCount={unreadMessagesCount}
            onMarkMessageRead={handleMarkMessageRead}
            onNavigate={handleNavigate}
          />
        );
    }
  };

  if (isPausedAccount) {
    return (
      <div className="instructor-paused-gate">
        <div className="instructor-paused-card">
          <div className="instructor-paused-icon">
            <ShieldAlert size={32} />
          </div>
          <h1>Instructor Account Temporarily Paused</h1>
          <p>
            Your instructor account has temporarily been paused by the administrator. Please contact the admin for further assistance.
          </p>
          <button type="button" className="btn btn-primary" onClick={onLogout}>
            <LogOut size={16} />
            <span>Log Out</span>
          </button>
        </div>
      </div>
    );
  }

  if (activeTab === 'create-course') {
    return (
      <CourseCreationFlow
        user={user}
        onCancel={() => setActiveTab('my-courses')}
        onCourseCreated={() => {
          fetchInstructorData();
        }}
        onNavigate={handleNavigate}
      />
    );
  }

  if (
    activeTab === 'content-modules' ||
    activeTab === 'content-resources' ||
    activeTab === 'content-assessments'
  ) {
    return (
      <DedicatedContentEditorPage
        editorType={activeTab}
        courseId={selectedCourseId}
        user={user}
        onBackToWorkspace={() => handleNavigate('manage-course', selectedCourseId)}
        onNavigate={handleNavigate}
      />
    );
  }

  return (
    <InstructorLayout
      sidebar={
        <InstructorSidebar
          activeTab={activeTab}
          setActiveTab={(tab) => handleNavigate(tab)}
          user={user}
          unreadAdminMessagesCount={unreadMessagesCount}
          onLogout={onLogout}
        />
      }
      loading={loading}
      onNavigate={handleNavigate}
    >
      {renderActiveTabContent()}
    </InstructorLayout>
  );
};
