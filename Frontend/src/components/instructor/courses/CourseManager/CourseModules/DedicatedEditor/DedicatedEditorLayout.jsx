import React from 'react';
import {
  ArrowLeft,
  ChevronRight,
  CheckCircle2,
  FileText,
  Sun,
  Moon
} from 'lucide-react';
import { useTheme } from '../../../../../../context/ThemeContext';
import { InstructorTip } from '../Common/InstructorTip';
import './DedicatedEditor.css';

export const DedicatedEditorLayout = ({
  courseTitle = 'Course',
  courseStatus = 'draft',
  pageTitle = 'Content Editor',
  breadcrumbSection = 'Content',
  guidanceTitle = 'Instructor Guidance',
  guidanceType = 'tip',
  onBackToWorkspace,
  fullBleed = false,
  children
}) => {
  const { theme, toggleTheme } = useTheme();

  return (
    <div className="dedicated-editor-root">
      {/* ── Top Dedicated App Bar ── */}
      <header className="dedicated-editor-appbar">
        <div className="appbar-left-group">
          {/* Brand Mark */}
          <div className="appbar-brand-mark">
            <span className="brand-logo-text">UpSkillr</span>
            <span className="brand-badge-studio">STUDIO</span>
          </div>

          <div className="appbar-vertical-divider" />

          {/* Back to Workspace Button */}
          <button
            type="button"
            className="btn-back-to-workspace"
            onClick={onBackToWorkspace}
            title="Return to Course Workspace"
          >
            <ArrowLeft size={16} />
            <span>Back to Workspace</span>
          </button>

          <div className="appbar-vertical-divider" />

          {/* Breadcrumb Hierarchy */}
          <nav className="editor-breadcrumbs" aria-label="Breadcrumb">
            <span className="crumb-segment crumb-courses">Courses</span>
            <ChevronRight size={14} className="crumb-arrow" />
            <span className="crumb-segment crumb-course-name" title={courseTitle}>
              {courseTitle}
            </span>
            <ChevronRight size={14} className="crumb-arrow" />
            <span className="crumb-segment crumb-active">{breadcrumbSection}</span>
          </nav>
        </div>

        <div className="appbar-right-group">
          {/* Theme Toggle Button */}
          <button
            type="button"
            className="btn-theme-toggle-appbar"
            onClick={toggleTheme}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          {/* Course Status Pill */}
          <span className={`status-pill status-${courseStatus}`}>
            <span className="status-dot" />
            <span>{courseStatus === 'completed' ? 'Completed' : courseStatus === 'published' ? 'Published' : 'Draft'}</span>
          </span>
        </div>
      </header>

      {/* ── Main Focused Content Workspace ── */}
      <main className={`dedicated-editor-main-container ${fullBleed ? 'full-bleed-workspace' : ''}`}>
        {/* Editor Guidance Banner */}
        {/* Dedicated Page Body */}
        <div className={`dedicated-editor-content-card ${fullBleed ? 'full-bleed-content' : ''}`}>
          {children}
        </div>
      </main>
    </div>
  );
};
