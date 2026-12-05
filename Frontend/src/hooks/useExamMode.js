import { useEffect, useRef, useCallback } from 'react';

/**
 * Reusable Fullscreen & Anti-Cheating Exam Mode hook for Quizzes and Assessments.
 * Monitors visibilitychange, fullscreenchange, and pagehide while an exam attempt is active.
 */
export function useExamMode({ isExamActive, onViolation, onWarning }) {
  const violationTriggeredRef = useRef(false);
  const wasFullscreenEnteredRef = useRef(false);
  const warningShownRef = useRef(false);
  const onViolationRef = useRef(onViolation);
  const onWarningRef = useRef(onWarning);
  onViolationRef.current = onViolation;
  onWarningRef.current = onWarning;

  const resetExamGuard = useCallback(() => {
    violationTriggeredRef.current = false;
    wasFullscreenEnteredRef.current = !!document.fullscreenElement;
  }, []);

  const requestFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        wasFullscreenEnteredRef.current = true;
        return true;
      }
      const el = document.documentElement;
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else if (el.msRequestFullscreen) {
        await el.msRequestFullscreen();
      } else {
        return false;
      }
      wasFullscreenEnteredRef.current = true;
      return true;
    } catch (err) {
      console.warn('Fullscreen request denied or failed:', err);
      return false;
    }
  }, []);

  const exitFullscreenSafely = useCallback(async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch (err) {
      // Ignore if already exited
    }
  }, []);

  const triggerViolation = useCallback((reason) => {
    if (violationTriggeredRef.current) return;
    violationTriggeredRef.current = true;
    if (onViolationRef.current) {
      onViolationRef.current(reason);
    }
  }, []);

  useEffect(() => {
    if (!isExamActive) {
      violationTriggeredRef.current = false;
      return;
    }

    if (document.fullscreenElement) {
      wasFullscreenEnteredRef.current = true;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        triggerViolation('TAB_SWITCH');
      }
    };

    const handleFullscreenChange = () => {
      if (document.fullscreenElement) {
        wasFullscreenEnteredRef.current = true;
      } else if (wasFullscreenEnteredRef.current) {
        triggerViolation('FULLSCREEN_EXIT');
      }
    };

    const handlePageHide = () => {
      triggerViolation('PAGE_HIDDEN');
    };

    const handleBlur = () => {
      if (violationTriggeredRef.current || warningShownRef.current) return;
      if (document.visibilityState === 'visible' && onWarningRef.current) {
        warningShownRef.current = true;
        onWarningRef.current(
          'Leaving this examination or switching to another browser tab may result in automatic submission of your test with 0 marks.'
        );
      }
    };

    const handleBeforeUnload = (e) => {
      if (violationTriggeredRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('blur', handleBlur);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('blur', handleBlur);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isExamActive, triggerViolation]);

  const preventEvent = useCallback((e) => {
    if (!isExamActive) return;
    e.preventDefault();
  }, [isExamActive]);

  const examProtectionProps = isExamActive
    ? {
        onCopy: preventEvent,
        onCut: preventEvent,
        onPaste: preventEvent,
        onContextMenu: preventEvent,
        onDragStart: preventEvent,
        style: { userSelect: 'none', WebkitUserSelect: 'none' }
      }
    : {};

  return {
    requestFullscreen,
    exitFullscreenSafely,
    resetExamGuard,
    examProtectionProps
  };
}
