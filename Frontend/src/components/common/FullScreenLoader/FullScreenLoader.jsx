import { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import './FullScreenLoader.css';

const DEFAULT_STATUS_MESSAGES = [
  'Initializing your workspace...',
  'Fetching your courses...',
  'Preparing your learning progress...',
  'Almost there...'
];

/**
 * FullScreenLoader
 * Dedicated, full-viewport branded loading experience for UpSkillr.
 * Renders as a separate top-level screen covering the entire viewport,
 * hiding previous page content and preventing interaction while active.
 */
export const FullScreenLoader = ({
  isVisible = true,
  title = 'Preparing Your Learning Space',
  subtitle = 'Loading your dashboard and getting everything ready...',
  messages = DEFAULT_STATUS_MESSAGES,
  messageIntervalMs = 1500
}) => {
  const [prevVisible, setPrevVisible] = useState(isVisible);
  const [shouldRender, setShouldRender] = useState(isVisible);
  const [isExiting, setIsExiting] = useState(false);
  const [messageIndex, setMessageIndex] = useState(0);

  if (isVisible !== prevVisible) {
    setPrevVisible(isVisible);
    if (isVisible) {
      setShouldRender(true);
      setIsExiting(false);
      setMessageIndex(0);
    } else if (shouldRender) {
      setIsExiting(true);
    }
  }

  // Unmount cleanly after the smooth exit fade finishes
  useEffect(() => {
    if (!isExiting) return undefined;
    const timer = setTimeout(() => {
      setShouldRender(false);
      setIsExiting(false);
    }, 200);
    return () => clearTimeout(timer);
  }, [isExiting]);

  // Lock background scroll while full-screen loader is active
  useEffect(() => {
    if (!isVisible) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isVisible]);

  // Rotate subtle status messages smoothly while loading
  useEffect(() => {
    if (!isVisible || !Array.isArray(messages) || messages.length <= 1) {
      return undefined;
    }

    const interval = setInterval(() => {
      setMessageIndex((prev) => (prev + 1) % messages.length);
    }, messageIntervalMs);

    return () => clearInterval(interval);
  }, [isVisible, messages, messageIntervalMs]);

  if (!shouldRender) {
    return null;
  }

  const activeMessage =
    Array.isArray(messages) && messages.length > 0
      ? messages[messageIndex % messages.length]
      : '';

  return (
    <div
      className={`upskillr-fullscreen-loader ${isExiting ? 'is-exiting' : 'is-active'}`}
      role="status"
      aria-live="polite"
      aria-busy={!isExiting}
      aria-hidden={isExiting}
      aria-label={title}
    >
      {/* Subtle radial ambient glow */}
      <div className="fsl-ambient-glow" aria-hidden="true" />
      <div className="fsl-grid-pattern" aria-hidden="true" />

      <div className="fsl-content">
        {/* 1. UpSkillr Brand Identity */}
        <div className="fsl-brand">
          <div className="fsl-brand-badge" aria-hidden="true">
            <BookOpen size={20} className="fsl-brand-icon" />
          </div>
          <span className="fsl-brand-wordmark">UpSkillR</span>
        </div>

        {/* 2. Modern Circular Progress / Loading Animation */}
        <div className="fsl-loader-stage" aria-hidden="true">
          <div className="fsl-glow-halo" />

          {/* Primary Smooth Rotating Ring */}
          <svg className="fsl-ring-svg fsl-ring-primary" viewBox="0 0 120 120">
            <defs>
              <linearGradient id="fslRingGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="currentColor" stopOpacity="1" />
                <stop offset="65%" stopColor="currentColor" stopOpacity="0.45" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            <circle
              className="fsl-ring-track"
              cx="60"
              cy="60"
              r="52"
              fill="none"
              strokeWidth="3.5"
            />
            <circle
              className="fsl-ring-arc"
              cx="60"
              cy="60"
              r="52"
              fill="none"
              stroke="url(#fslRingGradient)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray="215 120"
            />
          </svg>

          {/* Secondary Counter-Rotating Inner Ring */}
          <svg className="fsl-ring-svg fsl-ring-secondary" viewBox="0 0 120 120">
            <circle
              className="fsl-ring-inner-arc"
              cx="60"
              cy="60"
              r="40"
              fill="none"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray="65 186"
            />
          </svg>

          {/* Orbiting Glowing Indicator Dot */}
          <div className="fsl-orbit-track">
            <span className="fsl-orbit-dot" />
          </div>

          {/* Central Pulsing UpSkillr Emblem */}
          <div className="fsl-center-emblem">
            <BookOpen size={26} className="fsl-center-icon" />
          </div>
        </div>

        {/* 3. Main Copy */}
        <div className="fsl-copy-block">
          <h1 className="fsl-title">{title}</h1>
          <p className="fsl-subtitle">{subtitle}</p>
        </div>

        {/* 4. Subtle Rotating Status Message */}
        {activeMessage && (
          <div className="fsl-status-pill">
            <span className="fsl-status-dot" aria-hidden="true" />
            <span key={messageIndex} className="fsl-status-text">
              {activeMessage}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default FullScreenLoader;
