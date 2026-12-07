import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Users,
  CheckCircle2,
  Layers,
  FileText,
  TrendingUp,
  Award,
  AlertTriangle,
  ChevronDown
} from 'lucide-react';
import { LineChartComponent } from './AnalyticsCharts';
import { API_BASE } from '../../../../config/api';
import './InstructorAnalytics.css';

const DATE_RANGES = ['7D', '30D', '3M', '6M', '1Y'];

export const InstructorAnalytics = ({ courses: initialCourses = [] }) => {
  const [selectedCourseId, setSelectedCourseId] = useState('all');
  const [dateRange, setDateRange] = useState('30D');
  const [coursesList, setCoursesList] = useState(initialCourses);
  const [analyticsData, setAnalyticsData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [participationTab, setParticipationTab] = useState('quiz'); // 'quiz' | 'assessment'

  useEffect(() => {
    fetchInstructorCourses();
  }, []);

  useEffect(() => {
    fetchAnalyticsData(selectedCourseId, dateRange);
  }, [selectedCourseId, dateRange]);

  const fetchInstructorCourses = async () => {
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(`${API_BASE}/courses/instructor/my-courses`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      if (data.success && data.courses) {
        setCoursesList(data.courses);
      }
    } catch (err) {
      console.error('Failed to fetch instructor courses for analytics dropdown', err);
    }
  };

  const fetchAnalyticsData = async (courseId, range) => {
    setLoading(true);
    setError(null);
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const params = new URLSearchParams();
      if (courseId && courseId !== 'all') params.set('courseId', courseId);
      if (range) params.set('range', range);
      const response = await fetch(`${API_BASE}/courses/instructor/analytics?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();
      if (data.success) {
        setAnalyticsData(data);
      } else {
        setError(data.message || 'Failed to load analytics data.');
      }
    } catch (err) {
      console.error('Fetch Analytics Error:', err);
      setError('Network error loading analytics. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const renderEngagementSection = (engagement, title) => {
    const safe = engagement || {
      totalUniqueLearners: 0,
      activeLearners: 0,
      inProgressLearners: 0,
      notStartedLearners: 0,
      completedLearners: 0,
      stoppedLearners: 0
    };
    const rows = [
      { label: 'Active Learners', count: safe.activeLearners, color: '#10b981' },
      { label: 'In Progress', count: safe.inProgressLearners, color: '#3b82f6' },
      { label: 'Not Started', count: safe.notStartedLearners, color: '#f59e0b' },
      { label: 'Completed', count: safe.completedLearners, color: '#8b5cf6' },
      { label: 'Stopped / Inactive', count: safe.stoppedLearners, color: '#6b7280' }
    ];

    return (
      <div className="analytics-card chart-card">
        <div className="chart-card-header">
          <div>
            <h3>{title}</h3>
            <p className="chart-desc">
              {safe.totalUniqueLearners} unique {safe.totalUniqueLearners === 1 ? 'learner' : 'learners'}
            </p>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
          {rows.map((r) => {
            const pct = safe.totalUniqueLearners > 0
              ? Math.round((r.count / safe.totalUniqueLearners) * 100)
              : 0;
            return (
              <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '50%', backgroundColor: r.color, flexShrink: 0 }} />
                <span style={{ flex: 1, fontSize: '0.88rem' }}>{r.label}</span>
                <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{r.count}</span>
                <span style={{ width: '44px', textAlign: 'right', fontSize: '0.8rem', opacity: 0.7 }}>{pct}%</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderTrendSection = (trend) => {
    const series = (trend?.series || []).map((pt) => ({
      label: pt.label,
      value: pt.cumulativeCount
    }));

    return (
      <div className="analytics-card chart-card">
        <div className="chart-card-header">
          <div>
            <h3>Enrollment Progress Trend</h3>
            <p className="chart-desc">Cumulative enrollments over the selected period</p>
          </div>
          <div className="analytics-filter-group" role="group" aria-label="Date range filter">
            {DATE_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setDateRange(r)}
                className={`analytics-filter-btn ${dateRange === r ? 'active' : ''}`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        {series.length === 0 ? (
          <div className="chart-empty-state">No enrollment trend data available for this period.</div>
        ) : (
          <div className="chart-body">
            <LineChartComponent data={series} height={240} />
          </div>
        )}
      </div>
    );
  };

  const isAllCourses = !analyticsData || analyticsData.viewMode === 'all';
  const summary = analyticsData?.summaryCards || {};
  const overview = analyticsData?.courseOverview || {};

  return (
    <div className="instructor-analytics-page">
      {/* Header & Course Filter */}
      <div className="analytics-header">
        <div className="analytics-breadcrumb">
          <span>Analytics</span>
          <span className="breadcrumb-separator">→</span>
          <div className="course-select-wrapper">
            <select
              className="course-selector-dropdown"
              value={selectedCourseId}
              onChange={(e) => setSelectedCourseId(e.target.value)}
              aria-label="Filter analytics by course"
            >
              <option value="all">All Courses</option>
              {coursesList.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.title}
                </option>
              ))}
            </select>
            <ChevronDown className="select-dropdown-icon" size={18} />
          </div>
        </div>
        <p className="page-subtitle">Real-time course performance and learner engagement</p>
      </div>

      {loading ? (
        <div className="analytics-loading-state">
          <div className="analytics-spinner" />
          <span>Loading analytics...</span>
        </div>
      ) : error ? (
        <div className="analytics-error-state">
          <AlertTriangle size={20} />
          <span>{error}</span>
        </div>
      ) : isAllCourses ? (
        <>
          {/* 1. Top Metric Cards (All Courses - 3 cards, no Average Progress) */}
          <div className="analytics-summary-cards-grid">
            <div className="summary-card">
              <div className="summary-icon-wrap brand"><BookOpen size={20} /></div>
              <div className="summary-content">
                <span className="summary-title">Total Courses</span>
                <span className="summary-value">{summary.totalCourses ?? 0}</span>
                <span className="summary-subtext">
                  {summary.publishedCourses ?? 0} Published • {summary.draftCourses ?? 0} Draft
                </span>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-icon-wrap info"><Users size={20} /></div>
              <div className="summary-content">
                <span className="summary-title">Total Enrollments</span>
                <span className="summary-value">{summary.totalEnrollments ?? 0}</span>
                <span className="summary-subtext">{summary.totalLearners ?? 0} unique learners</span>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-icon-wrap purple"><CheckCircle2 size={20} /></div>
              <div className="summary-content">
                <span className="summary-title">Course Completions</span>
                <span className="summary-value">{summary.courseCompletions ?? 0}</span>
                <span className="summary-subtext">Completed enrollments</span>
              </div>
            </div>
          </div>

          {/* 2. Enrollment Progress Trend */}
          {renderTrendSection(analyticsData?.enrollmentTrend)}

          {/* 3. Overall Learner Engagement & 4. Top Performing Courses */}
          <div className="analytics-charts-grid">
            {renderEngagementSection(analyticsData?.learnerEngagement, 'Overall Learner Engagement')}

            <div className="analytics-card chart-card">
              <div className="chart-card-header">
                <div>
                  <h3>Top Performing Courses</h3>
                  <p className="chart-desc">Ordered by total enrollments</p>
                </div>
              </div>
              {(analyticsData?.topCourses || []).length === 0 ? (
                <div className="chart-empty-state">No courses available yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
                  {analyticsData.topCourses.map((course, idx) => (
                    <div key={course._id} style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                      <span style={{ fontWeight: 700, width: '20px', opacity: 0.7 }}>{idx + 1}</span>
                      {course.thumbnail ? (
                        <img
                          src={course.thumbnail}
                          alt={course.title}
                          style={{ width: '40px', height: '28px', objectFit: 'cover', borderRadius: '6px' }}
                        />
                      ) : (
                        <div style={{ width: '40px', height: '28px', borderRadius: '6px', backgroundColor: 'var(--border)' }} />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.88rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {course.title}
                        </div>
                        <div style={{ fontSize: '0.78rem', opacity: 0.7 }}>
                          {course.enrollmentCount} {course.enrollmentCount === 1 ? 'enrollment' : 'enrollments'}
                        </div>
                      </div>
                      <span style={{ fontWeight: 600, fontSize: '0.85rem' }}>{course.completionRate}%</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          {/* 1. Top Metric Cards (Individual Course) */}
          <div className="analytics-summary-cards-grid">
            <div className="summary-card">
              <div className="summary-icon-wrap info"><Users size={20} /></div>
              <div className="summary-content">
                <span className="summary-title">Total Enrollments</span>
                <span className="summary-value">{overview.totalEnrollments ?? 0}</span>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-icon-wrap purple"><CheckCircle2 size={20} /></div>
              <div className="summary-content">
                <span className="summary-title">Total Course Completions</span>
                <span className="summary-value">{overview.courseCompletions ?? 0}</span>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-icon-wrap brand"><Layers size={20} /></div>
              <div className="summary-content">
                <span className="summary-title">Total Modules</span>
                <span className="summary-value">{overview.totalModules ?? 0}</span>
              </div>
            </div>

            <div className="summary-card">
              <div className="summary-icon-wrap warning"><FileText size={20} /></div>
              <div className="summary-content">
                <span className="summary-title">Total Assessments</span>
                <span className="summary-value">{overview.totalAssessments ?? 0}</span>
              </div>
            </div>
          </div>

          {/* 2. Enrollment Progress Trend */}
          {renderTrendSection(analyticsData?.enrollmentTrend)}

          {/* 3. Learner Engagement & 4. Module Completion */}
          <div className="analytics-charts-grid">
            {renderEngagementSection(analyticsData?.learnerEngagement, 'Learner Engagement')}

            <div className="analytics-card chart-card">
              <div className="chart-card-header">
                <div>
                  <h3>Module Completion</h3>
                  <p className="chart-desc">Learners who completed all lessons in each module</p>
                </div>
              </div>
              {(analyticsData?.moduleCompletion || []).length === 0 ? (
                <div className="chart-empty-state">No modules in this course yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px', maxHeight: '280px', overflowY: 'auto' }}>
                  {analyticsData.moduleCompletion.map((mod) => (
                    <div key={mod.moduleId} style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                        <span style={{ fontWeight: 600 }}>{mod.title}</span>
                        <span style={{ opacity: 0.8 }}>{mod.completedCount}/{mod.totalEnrolled} ({mod.completionRate}%)</span>
                      </div>
                      <div style={{ height: '6px', borderRadius: '999px', backgroundColor: 'var(--border)', overflow: 'hidden' }}>
                        <div style={{ width: `${mod.completionRate}%`, height: '100%', backgroundColor: '#10b981' }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 5. Quiz and Assessment Participation */}
          <div className="analytics-card chart-card">
            <div className="chart-card-header">
              <div>
                <h3>Quiz and Assessment Participation</h3>
                <p className="chart-desc">Unique learner participation across course evaluations</p>
              </div>
              <div className="analytics-filter-group" role="group" aria-label="Evaluation type">
                <button
                  type="button"
                  onClick={() => setParticipationTab('quiz')}
                  className={`analytics-filter-btn ${participationTab === 'quiz' ? 'active' : ''}`}
                >
                  Quiz
                </button>
                <button
                  type="button"
                  onClick={() => setParticipationTab('assessment')}
                  className={`analytics-filter-btn ${participationTab === 'assessment' ? 'active' : ''}`}
                >
                  Assessment
                </button>
              </div>
            </div>

            {(() => {
              const p = analyticsData?.participation?.[participationTab] || {
                attemptedLearners: 0,
                notAttemptedLearners: 0,
                participationRate: 0,
                totalSubmissions: 0
              };
              return (
                <div className="analytics-summary-cards-grid">
                  <div className="summary-card">
                    <div className="summary-content">
                      <span className="summary-title">Attempted Learners</span>
                      <span className="summary-value">{p.attemptedLearners}</span>
                    </div>
                  </div>
                  <div className="summary-card">
                    <div className="summary-content">
                      <span className="summary-title">Not Attempted</span>
                      <span className="summary-value">{p.notAttemptedLearners}</span>
                    </div>
                  </div>
                  <div className="summary-card">
                    <div className="summary-content">
                      <span className="summary-title">Participation Rate</span>
                      <span className="summary-value">{p.participationRate}%</span>
                    </div>
                  </div>
                  <div className="summary-card">
                    <div className="summary-content">
                      <span className="summary-title">Total Submissions</span>
                      <span className="summary-value">{p.totalSubmissions}</span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </>
      )}
    </div>
  );
};
