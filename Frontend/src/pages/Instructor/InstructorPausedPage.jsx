import React from 'react';
import { ShieldAlert, Home, LogOut, BookOpen } from 'lucide-react';
import '../../components/instructor/dashboard/InstructorDashboardOverview/InstructorDashboardOverview.css';

export function InstructorPausedPage({ onLogout }) {
  const navigateHome = () => {
    window.history.pushState({}, '', '/');
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path: '/' } }));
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

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', marginTop: '6px' }}>
          <button
            type="button"
            className="btn btn-primary"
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
