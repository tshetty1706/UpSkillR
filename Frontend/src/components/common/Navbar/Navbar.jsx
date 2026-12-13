import React, { useState, useEffect } from 'react';
import { useTheme } from '../../../context/ThemeContext';
import { Search, Sun, Moon, Menu, X, BookOpen, LogOut, User, LayoutDashboard, GraduationCap } from 'lucide-react';
import './Navbar.css';
import { Avatar } from '../Avatar/Avatar';
import { NotificationBell } from '../NotificationBell/NotificationBell';
import { LogoutModal } from '../LogoutModal/LogoutModal';
import { LearnerTopNav } from '../../learner/dashboard/LearnerTopNav';
import { recordCourseReturnUrl, isCourseInternalUrl } from '../../../utils/navigationHelper';

export const Navbar = ({ user: propUser }) => {
  const { theme, toggleTheme, isDarkMode } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => {
    if (propUser) return propUser;
    const userStr = sessionStorage.getItem('upskillr_user');
    if (userStr) {
      try {
        return JSON.parse(userStr);
      } catch (err) {
        return null;
      }
    }
    return null;
  });
  const [currentPath, setCurrentPath] = useState(window.location.pathname);

  useEffect(() => {
    if (propUser !== undefined) {
      setCurrentUser(propUser);
    }
  }, [propUser]);

  useEffect(() => {
    const updateUserAndPath = (e) => {
      if (e?.detail?.path) {
        setCurrentPath(e.detail.path);
      } else {
        setCurrentPath(window.location.pathname);
      }

      if (propUser !== undefined) {
        setCurrentUser(propUser);
      } else {
        const userStr = sessionStorage.getItem('upskillr_user');
        if (userStr) {
          try {
            setCurrentUser(JSON.parse(userStr));
          } catch (err) {
            console.error('Failed to parse user details');
          }
        } else {
          setCurrentUser(null);
        }
      }
    };

    // Load initial path & user
    updateUserAndPath();

    window.addEventListener('popstate', updateUserAndPath);
    window.addEventListener('upskillr_navigate', updateUserAndPath);
    window.addEventListener('upskillr_user_updated', updateUserAndPath);

    return () => {
      window.removeEventListener('popstate', updateUserAndPath);
      window.removeEventListener('upskillr_navigate', updateUserAndPath);
      window.removeEventListener('upskillr_user_updated', updateUserAndPath);
    };
  }, []);

  const isActive = (path) => {
    const normCurrent = currentPath.toLowerCase();
    const normTarget = path.toLowerCase();
    if (normTarget === '/') {
      return normCurrent === '/' || normCurrent === '';
    }
    if (normTarget === '/instructors') {
      return normCurrent.startsWith('/instructors') || /^\/(?:explore-courses|explore)\/instructor\//.test(normCurrent);
    }
    if (normTarget === '/explore' && /^\/(?:explore-courses|explore)\/instructor\//.test(normCurrent)) {
      return false;
    }
    return normCurrent.startsWith(normTarget);
  };

  const navigate = (path) => {
    const currentFull = window.location.pathname + window.location.search;
    if (currentFull === path) return;
    if (isCourseInternalUrl(path) && !isCourseInternalUrl(currentFull)) {
      recordCourseReturnUrl(currentFull);
    }
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
    setCurrentPath(path);
  };

  const handleLogout = async () => {
    try {
      await fetch('http://localhost:5000/api/auth/logout', {
        method: 'POST',
        credentials: 'include'
      });
    } catch (e) { }
    sessionStorage.removeItem('upskillr_token');
    sessionStorage.removeItem('upskillr_user');
    localStorage.removeItem('upskillr_token');
    localStorage.removeItem('upskillr_user');
    setCurrentUser(null);
    navigate('/');
  };

  const effectiveUser = propUser !== undefined ? propUser : currentUser;

  // When user is a logged-in learner, display the Learner Dashboard Top Navigation Bar
  if (effectiveUser && effectiveUser.role === 'learner') {
    return (
      <>
        <LearnerTopNav
          user={effectiveUser}
          onLogoutClick={() => setShowLogoutModal(true)}
          onLogoClick={() => navigate('/learner/dashboard')}
          onNavigateToCourse={(cId) => navigate(`/courses/${cId}`)}
        />
        <LogoutModal
          isOpen={showLogoutModal}
          onClose={() => setShowLogoutModal(false)}
          onConfirm={handleLogout}
        />
      </>
    );
  }

  return (
    <header className="navbar-header">
      <div className="container navbar-container">
        {/* LEFT: Logo */}
        <a 
          href="/" 
          className="navbar-logo" 
          aria-label="UpSkillr Home"
          onClick={(e) => { e.preventDefault(); navigate('/'); }}
        >
          <div className="logo-icon-wrapper">
            <BookOpen className="logo-icon" size={24} aria-hidden="true" />
          </div>
          <span className="logo-text">UpSkillR</span>
        </a>

        {/* CENTER: Desktop Navigation */}
        <nav className="navbar-nav" aria-label="Main Navigation">
          <a 
            href="/" 
            className={`nav-link ${isActive('/') ? 'active' : ''}`}
            onClick={(e) => { e.preventDefault(); navigate('/'); }}
          >
            Home
          </a>
          <a 
            href="/explore" 
            className={`nav-link ${isActive('/explore') || isActive('/courses') ? 'active' : ''}`}
            onClick={(e) => { e.preventDefault(); navigate('/explore'); }}
          >
            Courses
          </a>
          <a 
            href="/instructors" 
            className={`nav-link ${isActive('/instructors') ? 'active' : ''}`}
            onClick={(e) => { e.preventDefault(); navigate('/instructors'); }}
          >
            Instructors
          </a>
        </nav>

        {/* RIGHT: Actions */}
        <div className="navbar-actions">
          <button 
            className="icon-btn" 
            aria-label="Search courses"
            onClick={() => navigate('/explore')}
          >
            <Search size={19} aria-hidden="true" />
          </button>

          <button className="icon-btn" onClick={toggleTheme} aria-label={isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode"}>
            {isDarkMode ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
          </button>

          {currentUser ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {currentUser.role !== 'instructor' && (
                <NotificationBell
                  userRole={currentUser.role}
                  onNavigateToCourse={() => navigate('/learner')}
                />
              )}
              <div
                className="navbar-avatar-wrapper"
                onClick={() => navigate(currentUser.role === 'instructor' ? '/instructor' : '/learner')}
                title="Go to Dashboard"
                style={{ cursor: 'pointer', display: 'flex', alignItems: 'center' }}
              >
                <Avatar image={currentUser.avatar} name={currentUser.fullName} size="small" />
              </div>

              {currentUser.role === 'instructor' ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate('/instructor')}
                >
                  <LayoutDashboard size={16} />
                  <span>Studio</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => navigate('/learner')}
                >
                  <GraduationCap size={16} />
                  <span>My Learning</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '8px 12px', minHeight: '38px' }}
                onClick={() => setShowLogoutModal(true)}
                title="Log Out"
              >
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <>
              <a 
                href="/login" 
                className="login-link"
                onClick={(e) => { e.preventDefault(); navigate('/login'); }}
              >
                Log in
              </a>

              <a 
                href="/signup" 
                className="btn btn-primary start-learning-btn"
                onClick={(e) => { e.preventDefault(); navigate('/signup'); }}
              >
                Start Learning
              </a>
            </>
          )}

          {/* Mobile Menu Toggle */}
          <button 
            className="mobile-toggle-btn"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle Navigation Menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={24} aria-hidden="true" /> : <Menu size={24} aria-hidden="true" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="mobile-menu-drawer">
          <nav className="mobile-nav-links" aria-label="Mobile Navigation">
            <a 
              href="/" 
              className={`mobile-nav-link ${isActive('/') ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); setMobileMenuOpen(false); navigate('/'); }}
            >
              Home
            </a>
            <a 
              href="/explore" 
              className={`mobile-nav-link ${isActive('/explore') || isActive('/courses') ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); setMobileMenuOpen(false); navigate('/explore'); }}
            >
              Courses
            </a>
            <a 
              href="/instructors" 
              className={`mobile-nav-link ${isActive('/instructors') ? 'active' : ''}`}
              onClick={(e) => { e.preventDefault(); setMobileMenuOpen(false); navigate('/instructors'); }}
            >
              Instructors
            </a>
            <hr className="mobile-divider" />
            {currentUser ? (
              <button
                type="button"
                className="btn btn-outline mobile-start-btn"
                onClick={() => { setMobileMenuOpen(false); setShowLogoutModal(true); }}
              >
                Log out ({currentUser.fullName})
              </button>
            ) : (
              <>
                <a 
                  href="/login" 
                  className="mobile-nav-link" 
                  onClick={(e) => { e.preventDefault(); setMobileMenuOpen(false); navigate('/login'); }}
                >
                  Log in
                </a>
                <a 
                  href="/signup" 
                  className="btn btn-primary mobile-start-btn" 
                  onClick={(e) => { e.preventDefault(); setMobileMenuOpen(false); navigate('/signup'); }}
                >
                  Start Learning
                </a>
              </>
            )}
          </nav>
        </div>
      )}

      <LogoutModal 
        isOpen={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={handleLogout}
      />
    </header>
  );
};
