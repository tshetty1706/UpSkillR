import React, { useState, useEffect } from 'react';
import { subscribeColdStart } from '../../../lib/queryClient';
import './SkeletonLoaders.css';

export const ColdStartNotice = ({ inline = false }) => {
  const [isWakingUp, setIsWakingUp] = useState(false);

  useEffect(() => subscribeColdStart(setIsWakingUp), []);

  if (!isWakingUp) return null;

  return (
    <div
      className={inline ? 'upskillr-cold-start-banner' : 'upskillr-cold-start-floating'}
      role="status"
      aria-live="polite"
    >
      <span className="upskillr-cold-start-dot" aria-hidden="true" />
      <span>Waking up the server, this can take a few seconds...</span>
    </div>
  );
};

export const DashboardSkeleton = ({ showColdStart = true }) => (
  <div className="upskillr-skeleton-page" aria-busy="true" aria-label="Loading dashboard">
    {showColdStart && <ColdStartNotice inline />}
    <div className="upskillr-skeleton-box upskillr-skeleton-header" />
    <div className="upskillr-skeleton-stats-grid">
      <div className="upskillr-skeleton-box upskillr-skeleton-stat-card" />
      <div className="upskillr-skeleton-box upskillr-skeleton-stat-card" />
      <div className="upskillr-skeleton-box upskillr-skeleton-stat-card" />
      <div className="upskillr-skeleton-box upskillr-skeleton-stat-card" />
    </div>
    <div className="upskillr-skeleton-cards-grid">
      <div className="upskillr-skeleton-box upskillr-skeleton-card" />
      <div className="upskillr-skeleton-box upskillr-skeleton-card" />
      <div className="upskillr-skeleton-box upskillr-skeleton-card" />
    </div>
  </div>
);

export const CoursePageSkeleton = () => (
  <div className="upskillr-skeleton-page" aria-busy="true" aria-label="Loading course">
    <ColdStartNotice inline />
    <div className="upskillr-skeleton-box upskillr-skeleton-hero" />
    <div className="upskillr-skeleton-box upskillr-skeleton-header" />
    <div className="upskillr-skeleton-cards-grid">
      <div className="upskillr-skeleton-box upskillr-skeleton-card" />
      <div className="upskillr-skeleton-box upskillr-skeleton-card" />
      <div className="upskillr-skeleton-box upskillr-skeleton-card" />
    </div>
  </div>
);
