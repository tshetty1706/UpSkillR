import React, { lazy, Suspense } from 'react';
import { UnsupportedContent } from './UnsupportedContent.jsx';
import { ErrorBoundary } from '../../../components/common/ErrorBoundary/ErrorBoundary.jsx';

const VideoLesson = lazy(() => import('./VideoLesson.jsx'));
const ArticleLesson = lazy(() => import('./ArticleLesson.jsx'));
const PdfLesson = lazy(() => import('./PdfLesson.jsx'));
const QuizWorkspaceContainer = lazy(() => import('./QuizWorkspaceContainer.jsx'));
const ExerciseLesson = lazy(() => import('./ExerciseLesson.jsx'));

const LessonPaneFallback = () => (
  <div style={{ padding: '24px 0', display: 'flex', flexDirection: 'column', gap: '14px' }} aria-busy="true">
    <div className="upskillr-skeleton-box" style={{ height: '320px', width: '100%' }} />
    <div className="upskillr-skeleton-box" style={{ height: '24px', width: '55%' }} />
    <div className="upskillr-skeleton-box" style={{ height: '16px', width: '85%' }} />
  </div>
);

/**
 * Centralized Dynamic Content Renderer
 * Responsibilities:
 * - Receive selected lesson and content item.
 * - Route to the exact subcomponent based on normalized content type.
 * - Guarantee that Sidebar and Main Content always render the same content type.
 * - Quizzes use the dedicated Quiz Information Page & Leaderboard interface.
 * - Handle missing or unsupported content gracefully without broken UI or mock data.
 */
export const LessonContentRenderer = ({
  lesson,
  contentItem,
  contentType,
  course,
  videoState = {},
  quizState = {},
  codeState = {},
  bookmarkState = {},
  moduleIdx,
  lessonIdx,
  itemIdx
}) => {
  if (!lesson) {
    return null;
  }

  let body = null;
  switch (contentType) {
    case 'video':
      body = (
        <VideoLesson
          key={contentItem?._id || lesson?._id || 'video-lesson'}
          lesson={lesson}
          contentItem={contentItem}
          course={course}
          courseId={course?._id}
          isCompleted={videoState.isCompleted}
          onWatchEligibilityChange={videoState.onWatchEligibilityChange}
          videoRef={videoState.videoRef}
          onTimeUpdate={videoState.onTimeUpdate}
          onPlay={videoState.onPlay}
          onPause={videoState.onPause}
          onLoadedMetadata={videoState.onLoadedMetadata}
        />
      );
      break;

    case 'article':
      body = (
        <ArticleLesson
          lesson={lesson}
          contentItem={contentItem}
        />
      );
      break;

    case 'pdf':
      body = (
        <PdfLesson
          lesson={lesson}
          contentItem={contentItem}
        />
      );
      break;

    case 'quiz':
      body = (
        <QuizWorkspaceContainer
          lesson={lesson}
          contentItem={contentItem}
          course={course}
          bookmarkState={bookmarkState}
          moduleIdx={moduleIdx}
          lessonIdx={lessonIdx}
          itemIdx={itemIdx}
        />
      );
      break;

    case 'exercise':
      body = (
        <ExerciseLesson
          lesson={lesson}
          contentItem={contentItem}
          codeEditorInput={codeState.codeEditorInput}
          onCodeChange={codeState.onCodeChange}
          codeOutput={codeState.codeOutput}
          onRunCode={codeState.onRunCode}
          isExecutingCode={codeState.isExecutingCode}
          onResetCode={codeState.onResetCode}
        />
      );
      break;

    default:
      body = (
        <UnsupportedContent
          rawType={contentItem?.type || lesson?.type || 'unknown'}
          lessonTitle={contentItem?.title || lesson?.title || ''}
        />
      );
  }

  const resetKey = `${course?._id || ''}:${lesson?._id || ''}:${contentItem?._id || ''}:${contentType || ''}`;

  return (
    <ErrorBoundary
      variant="inline"
      resetKey={resetKey}
      title="Unable to load this lesson"
      message="Something went wrong while displaying this lesson. Please reload the page or try another item."
    >
      <Suspense fallback={<LessonPaneFallback />}>{body}</Suspense>
    </ErrorBoundary>
  );
};

export default LessonContentRenderer;
