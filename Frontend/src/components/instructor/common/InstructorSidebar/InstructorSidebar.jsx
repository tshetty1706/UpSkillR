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
  Mail,
  Menu,
  X
} from 'lucide-react';
import { useTheme } from '../../../../context/ThemeContext';
import './InstructorSidebar.css';
import { Avatar } from '../../../common/Avatar/Avatar';
import { LogoutModal } from '../../../common/LogoutModal/LogoutModal';

export const InstructorSidebar = ({ activeTab, setActiveTab, user, unreadAdminMessagesCount = 0, unreadInquiriesCount = 0, onLogout }) => {
  const { theme, toggleTheme, isDarkMode } = useTheme();
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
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
        { id: 'issues', label: 'Issues', icon: AlertTriangle },
        { id: 'inquiries', label: 'Course Inquiries', icon: MessageSquare, badge: unreadInquiriesCount }
      ]
    },
    {
      title: 'INSIGHTS',
      items: [
        { id: 'analytics', label: 'Analytics', icon: BarChart3 },

      ]
    },
    {
      title: 'ACCOUNT',
      items: [
        { id: 'admin-messages', label: 'Inbox', icon: Mail, badge: unreadAdminMessagesCount },
        { id: 'profile', label: 'Profile & Settings', icon: UserCheck }
      ]
    }
  ];

  return (
    <>
      {/* Mobile / Tablet Topbar */}
      <div className="instructor-mobile-topbar">
        <button
          type="button"
          className="instructor-mobile-menu-btn"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
        >
          <Menu size={22} />
        </button>
        <div className="instructor-mobile-brand">
          <BookMarked size={18} />
          <span>Instructor Studio</span>
        </div>
      </div>

      {/* Backdrop for mobile/tablet drawer */}
      {mobileOpen && (
        <div
          className="instructor-sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`instructor-sidebar ${mobileOpen ? 'open' : ''}`}>
        {/* Top Branding Badge */}
        <div className="sidebar-header">
          <a
            href="/"
            className="sidebar-brand"
            onClick={(e) => {
              e.preventDefault();
              setMobileOpen(false);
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
          <button
            type="button"
            className="instructor-sidebar-close-btn"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
          >
            <X size={20} />
          </button>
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
                        setMobileOpen(false);
                      }}
                    >
                      <IconComponent size={18} className="sidebar-btn-icon" />
                      <span className="sidebar-btn-label">{item.label}</span>

                      {item.badge > 0 && (
                        <span
                          style={{
                            minWidth: '18px',
                            height: '18px',
                            padding: '0 5px',
                            borderRadius: '999px',
                            backgroundColor: '#16a34a',
                            color: '#ffffff',
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0
                          }}
                        >
                          {item.badge > 99 ? '99+' : item.badge}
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
          onClick={() => {
            setActiveTab('profile');
            setMobileOpen(false);
          }}
          title="Open Profile & Settings"
          aria-label="Open Profile & Settings"
        >
          <Avatar image={user?.avatar} name={user?.fullName || user?.name} size="small" className="sidebar-avatar-override" />
          <div className="sidebar-user-info">
            <span className="sidebar-user-name">{user?.fullName || user?.name || 'Instructor'}</span>
            <span className="sidebar-user-email">Profile &amp; Settings</span>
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
    </>
  );
};
