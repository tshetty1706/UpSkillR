import React, { useState } from 'react';
import {
  BookOpen,
  Plus,
  Search,
  Layers,
  Users,
  Clock,
  Globe,
  Lock,
  FileEdit,
  CheckCircle2
} from 'lucide-react';
import './MyCourses.css';
import { CourseThumbnail } from '../../../common/CourseThumbnail';

export const MyCourses = ({ courses, onNavigate, onPublishToggle }) => {
  const [filterStatus, setFilterStatus] = useState('all'); // 'all' | 'published' | 'completed' | 'draft'
  const [searchQuery, setSearchQuery] = useState('');

  const filteredCourses = courses.filter((course) => {
    const courseStatus = (course.status || course.state || 'draft').toLowerCase();
    const matchesStatus =
      filterStatus === 'all' ? true : courseStatus === filterStatus.toLowerCase();
    const title = (course.title || '').toLowerCase();
    const category = (course.category || '').toLowerCase();
    const query = (searchQuery || '').toLowerCase().trim();
    const matchesQuery = !query || title.includes(query) || category.includes(query);
    return matchesStatus && matchesQuery;
  });

  const publishedCount = courses.filter(
    (c) => (c.status || c.state || '').toLowerCase() === 'published'
  ).length;
  const completedCount = courses.filter(
    (c) => (c.status || c.state || '').toLowerCase() === 'completed'
  ).length;
  const draftCount = courses.filter(
    (c) => (c.status || c.state || 'draft').toLowerCase() === 'draft'
  ).length;

  return (
    <div className="my-courses-page">

      {/* Page Header */}
      <div className="courses-page-header">
        <div className="header-title-group">
          <h1 className="page-title">My Courses</h1>
          <p className="page-subtitle">
            Manage your created courses, lessons, resources, and publishing settings.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onNavigate('create-course')}
        >
          <Plus size={18} />
          <span>Create New Course</span>
        </button>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="courses-toolbar">
        <div className="filter-tabs">
          <button
            type="button"
            className={`filter-tab ${filterStatus === 'all' ? 'active' : ''}`}
            onClick={() => setFilterStatus('all')}
          >
            All Courses ({courses.length})
          </button>
          <button
            type="button"
            className={`filter-tab ${filterStatus === 'published' ? 'active' : ''}`}
            onClick={() => setFilterStatus('published')}
          >
            Published ({publishedCount})
          </button>
          <button
            type="button"
            className={`filter-tab ${filterStatus === 'completed' ? 'active' : ''}`}
            onClick={() => setFilterStatus('completed')}
          >
            Completed ({completedCount})
          </button>
          <button
            type="button"
            className={`filter-tab ${filterStatus === 'draft' ? 'active' : ''}`}
            onClick={() => setFilterStatus('draft')}
          >
            Drafts ({draftCount})
          </button>
        </div>

        <div className="search-box-wrapper">
          <Search size={18} className="search-icon" />
          <input
            type="text"
            className="search-input"
            placeholder="Search by title or category..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Course Grid */}
      {filteredCourses.length === 0 ? (
        <div className="empty-courses-card">
          <div className="empty-icon-box">
            <BookOpen size={32} />
          </div>
          <h2>No Courses Found</h2>
          <p>
            {searchQuery || filterStatus !== 'all'
              ? 'No courses match your search criteria. Try adjusting your filters.'
              : 'You have not created any courses yet. Create your first course to get started.'}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onNavigate('create-course')}
          >
            <Plus size={18} />
            <span>Create Course</span>
          </button>
        </div>
      ) : (
        <div className="courses-card-grid">
          {filteredCourses.map((course) => (
            <div
              key={course._id}
              className="course-card"
              role="button"
              tabIndex={0}
              aria-label={`Open workspace for ${course.title}`}
              onClick={() => onNavigate('manage-course', course._id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onNavigate('manage-course', course._id);
                }
              }}
              style={{ cursor: 'pointer' }}
            >

              {/* Thumbnail */}
              <div className="course-card-thumb-wrap">
                <CourseThumbnail
                  src={course.thumbnail}
                  alt={course.title}
                  className="course-card-thumb"
                />
                <span className={`status-badge ${course.status}`}>
                  {course.status === 'completed' ? (
                    <><CheckCircle2 size={12} /><span>Completed</span></>
                  ) : course.status === 'published' ? (
                    <><Globe size={12} /><span>Published</span></>
                  ) : (
                    <><Lock size={12} /><span>Draft</span></>
                  )}
                </span>
              </div>

              {/* Card Body */}
              <div className="course-card-body">
                <span className="course-category">{course.category}</span>
                <h3 className="course-title">{course.title}</h3>

                <div className="course-metrics-row">
                  <div className="metric-item">
                    <Layers size={14} />
                    <span>{course.modules?.length || 0} {(course.modules?.length === 1) ? 'Module' : 'Modules'}</span>
                  </div>
                  <div className="metric-item">
                    <Users size={14} />
                    <span>{course.learnersCount || 0} {course.learnersCount === 1 ? 'Learner' : 'Learners'}</span>
                  </div>
                  <div className="metric-item">
                    <Clock size={14} />
                    <span>{new Date(course.updatedAt).toLocaleDateString()}</span>
                  </div>
                </div>
              </div>

              {/* Card Footer — Edit + Publish/Unpublish */}
              <div className="course-card-footer">
                <button
                  type="button"
                  className="btn btn-primary btn-sm btn-block"
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate('manage-course', course._id);
                  }}
                >
                  <FileEdit size={15} />
                  <span>Workspace</span>
                </button>

                {course.status !== 'completed' && (
                  <button
                    type="button"
                    className={`btn btn-sm btn-block ${course.status === 'published' ? 'btn-outline' : 'btn-publish'}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPublishToggle(course._id, course.status);
                    }}
                    title={course.status === 'published' ? 'Move back to Draft' : 'Publish Course Live'}
                  >
                    {course.status === 'published' ? (
                      <><Lock size={14} /><span>Unpublish</span></>
                    ) : (
                      <><Globe size={14} /><span>Publish</span></>
                    )}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
