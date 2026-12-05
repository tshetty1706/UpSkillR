import React, { useState } from 'react';
import {
  LayoutDashboard,
  BookOpen,
  PlusCircle,
  HelpCircle,
  AlertTriangle,
  BarChart3,
  Users,
  UserCheck,
  LogOut,
  ChevronRight,
  Sparkles,
  BookMarked,
  Sun,
  Moon,
  Home,
  MessageSquare,
  Mail
} from 'lucide-react';
import { useTheme } from '../../../../context/ThemeContext';
import './InstructorSidebar.css';
import { Avatar } from '../../../common/Avatar/Avatar';
import { LogoutModal } from '../../../common/LogoutModal/LogoutModal';

export const InstructorSidebar = ({ activeTab, setActiveTab, user, unreadAdminMessagesCount = 0, onLogout }) => {
  const { theme, toggleTheme, isDarkMode } = useTheme();
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const navSections = [
    {
      title: 'MAIN',
      items: [
        { id: 'home', label: 'Home Page', icon: Home },
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'my-courses', label: 'My Courses', icon: BookOpen },
        { id: 'create-course', label: 'Create Course', icon: PlusCircle }
      ]
    },
    {
      title: 'TEACHING / CONTENT',
      items: [
        { id: 'assessments', label: 'Assessments', icon: HelpCircle },
        { id: 'issues', label: 'Issues', icon: AlertTriangle },
        { id: 'inquiries', label: 'Course Inquiries', icon: MessageSquare }
      ]
    },
    {
      title: 'INSIGHTS',
      items: [
        { id: 'analytics', label: 'Analytics', icon: BarChart3 },
        { id: 'learners', label: 'Learners', icon: Users }
      ]
    },
    {
      title: 'ACCOUNT',
      items: [
        { id: 'admin-messages', label: 'Admin Messages', icon: Mail, badge: unreadAdminMessagesCount },
        { id: 'profile', label: 'Profile & Settings', icon: UserCheck }
      ]
    }
  ];

  return (
    <aside className="instructor-sidebar">
      {/* Top Branding Badge */}
      <div className="sidebar-header">
        <a 
          href="/" 
          className="sidebar-brand" 
          onClick={(e) => { 
            e.preventDefault(); 
            window.history.pushState({}, '', '/');
            window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/' } }));
          }}
          style={{ textDecoration: 'none', cursor: 'pointer' }}
        >
          <div className="sidebar-brand-icon">
            <BookMarked size={20} />
          </div>
          <div className="sidebar-brand-info">
            <span className="sidebar-brand-name">UpSkillr</span>
            <span className="sidebar-brand-badge">Instructor Studio</span>
          </div>
        </a>
      </div>

      {/* Navigation Sections */}
      <nav className="sidebar-nav" aria-label="Instructor Navigation">
        {navSections.map((section, idx) => (
          <div key={idx} className="sidebar-section">
            <span className="sidebar-section-title">{section.title}</span>
            <ul className="sidebar-menu-list">
              {section.items.map((item) => {
                const IconComponent = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`sidebar-nav-btn ${isActive ? 'active' : ''}`}
                      onClick={() => {
                        if (item.id === 'home') {
                          window.history.pushState({}, '', '/');
                          window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/' } }));
                        } else {
                          setActiveTab(item.id);
                        }
                      }}
                    >
                      <IconComponent size={18} className="sidebar-btn-icon" />
                      <span className="sidebar-btn-label">{item.label}</span>
                      {item.badge > 0 && (
                        <span
                          style={{
                            marginLeft: 'auto',
                            minWidth: '20px',
                            height: '20px',
                            padding: '0 6px',
                            borderRadius: '999px',
                            backgroundColor: '#16a34a',
                            color: '#ffffff',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                        >
                          {item.badge}
                        </span>
                      )}
                      {isActive && <ChevronRight size={14} className="sidebar-active-indicator" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Footer Profile, Theme Toggle & Logout */}
      <div className="sidebar-footer">
        <button
          type="button"
          className={`sidebar-user-card ${activeTab === 'profile' ? 'active' : ''}`}
          onClick={() => setActiveTab('profile')}
          title="Open Profile & Settings"
          aria-label="Open Profile & Settings"
        >
          <Avatar image={user?.avatar} name={user?.fullName} size="small" className="sidebar-avatar-override" />
          <div className="sidebar-user-info">
            <span className="sidebar-user-name">{user?.fullName || 'Instructor'}</span>
            <span className="sidebar-user-email">{user?.email || 'instructor@upskillr.com'}</span>
          </div>
        </button>

        <div className="sidebar-actions-row">
          <button 
            type="button" 
            className="sidebar-theme-btn"
            onClick={toggleTheme} 
            title={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}
          >
            {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
            <span>{isDarkMode ? 'Light' : 'Dark'}</span>
          </button>

          <button 
            type="button" 
            className="sidebar-logout-btn" 
            onClick={() => setShowLogoutModal(true)} 
            title="Log Out"
          >
            <LogOut size={15} />
            <span>Log out</span>
          </button>
        </div>
      </div>

      <LogoutModal
        isOpen={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={onLogout}
      />
    </aside>
  );
};
