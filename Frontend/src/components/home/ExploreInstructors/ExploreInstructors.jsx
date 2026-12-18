import React, { useState, useEffect } from 'react';
import { Search, Sparkles, BookOpen, Users, Award, ArrowRight, User, CheckCircle2, Star, X, SlidersHorizontal, ChevronDown, ChevronUp } from 'lucide-react';
import './ExploreInstructors.css';
import { Avatar } from '../../common/Avatar/Avatar';
import exploreInstructorSvg from '../../../assets/illustrations/explore_instructor.svg?raw';
import { API_BASE } from '../../../config/api';

export const ExploreInstructors = () => {
  const [instructors, setInstructors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedExpertiseTags, setSelectedExpertiseTags] = useState([]);
  const [showExpertiseFilter, setShowExpertiseFilter] = useState(false);
  const [sortBy, setSortBy] = useState('popular');

  const toggleExpertiseTag = (tag) => {
    setSelectedExpertiseTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  useEffect(() => {
    fetchInstructors();
  }, []);

  const fetchInstructors = async () => {
    setLoading(true);
    try {
      const response = await fetch(`${API_BASE}/auth/instructors`, { credentials: 'include' });
      const data = await response.json();
      if (data.success) {
        setInstructors(data.instructors || []);
      }
    } catch (err) {
      console.error('Failed to fetch instructors', err);
    } finally {
      setLoading(false);
    }
  };

  const handleViewCourses = (instructorId) => {
    if (!instructorId) return;
    const path = `/explore-courses/instructor/${instructorId}`;
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
  };

  const defaultExpertiseTags = [
    'React', 'Node.js', 'MongoDB', 'Express.js', 'JavaScript', 'Python',
    'Java', 'TypeScript', 'Data Science', 'Machine Learning', 'UI/UX Design',
    'AWS', 'Docker', 'SQL', 'Next.js', 'HTML/CSS'
  ];

  const expertiseOptions = Array.from(
    new Set([
      ...instructors.flatMap((inst) =>
        Array.isArray(inst?.expertise) ? inst.expertise.filter(Boolean) : []
      ),
      ...defaultExpertiseTags
    ])
  ).slice(0, 24);

  const filteredInstructors = instructors
    .filter((inst) => {
      const query = (searchQuery || '').trim().toLowerCase();
      const matchesName = (inst?.fullName || '').toLowerCase().includes(query);
      const matchesExpertiseSearch =
        Array.isArray(inst?.expertise) &&
        inst.expertise.some((exp) => (exp || '').toLowerCase().includes(query));
      const matchesQuery = !query || matchesName || matchesExpertiseSearch;

      const matchesExpertiseFilter =
        selectedExpertiseTags.length === 0 ||
        (Array.isArray(inst?.expertise) &&
          selectedExpertiseTags.every((tag) =>
            inst.expertise.some((exp) => (exp || '').toLowerCase() === tag.toLowerCase())
          ));

      return matchesQuery && matchesExpertiseFilter;
    })
    .sort((a, b) => {
      if (sortBy === 'rating') return (Number(b.averageRating || b.rating) || 0) - (Number(a.averageRating || a.rating) || 0);
      if (sortBy === 'courses') return (Number(b.coursesCount || b.totalCourses) || 0) - (Number(a.coursesCount || a.totalCourses) || 0);
      if (sortBy === 'name') return (a.fullName || '').localeCompare(b.fullName || '');
      const popA = (Number(a.learnersCount || a.totalLearners) || 0) * 10 + (Number(a.coursesCount || a.totalCourses) || 0);
      const popB = (Number(b.learnersCount || b.totalLearners) || 0) * 10 + (Number(b.coursesCount || b.totalCourses) || 0);
      return popB - popA;
    });

  const hasActiveFilters = selectedExpertiseTags.length > 0 || searchQuery.trim() !== '' || sortBy !== 'popular';

  return (
    <div className="explore-instructors-page section">
      <div className="container">
        {/* Explore Hero Redesign */}
        <div className="explore-hero">
          <div className="explore-hero-content">
            <div className="badge-pill hero-badge">
              <Sparkles size={14} />
              <span>EXPERT MENTORS</span>
            </div>
            <h1 className="explore-title">
              Learn from the <span className="text-highlight">Best</span>
            </h1>
            <p className="explore-subtitle">
              Connect with our industry-leading instructors, master real-world skills, and accelerate your learning journey.
            </p>
            <div className="explore-search-box">
              <Search size={20} className="explore-search-icon" />
              <input
                type="text"
                className="explore-search-input"
                placeholder="Search instructors by name or expertise (e.g. Web Development)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="explore-hero-illustration">
            <div
              className="explore-illustration"
              dangerouslySetInnerHTML={{ __html: exploreInstructorSvg }}
            />
          </div>
        </div>

        {/* Instructors Filter & Sort Bar */}
        <div className="explore-toolbar-top" style={{ marginBottom: showExpertiseFilter ? '0.75rem' : '1.25rem' }}>
          <div className="explore-toolbar-filters">
            <button
              type="button"
              className={`btn btn-outline toolbar-btn ${showExpertiseFilter ? 'active' : ''}`}
              onClick={() => setShowExpertiseFilter((prev) => !prev)}
              aria-expanded={showExpertiseFilter}
            >
              <SlidersHorizontal size={14} />
              <span>
                Expertise{selectedExpertiseTags.length > 0 ? ` (${selectedExpertiseTags.length})` : ''}
              </span>
              {showExpertiseFilter ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                className="btn btn-outline toolbar-btn"
                onClick={() => {
                  setSelectedExpertiseTags([]);
                  setSearchQuery('');
                  setSortBy('popular');
                }}
              >
                <X size={14} />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="explore-toolbar-sort">
            <select
              aria-label="Sort instructors"
              className="btn btn-outline toolbar-btn"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="popular">Most popular</option>
              <option value="rating">Highest rated</option>
              <option value="courses">Most courses</option>
              <option value="name">Name (A–Z)</option>
            </select>
          </div>
        </div>

        {showExpertiseFilter && (
          <div className="explore-toolbar-bottom" style={{ marginBottom: '1.25rem', flexWrap: 'wrap', gap: '8px' }}>
            <div className="category-chips-scroll" style={{ flexWrap: 'wrap', gap: '8px' }}>
              {expertiseOptions.map((exp) => {
                const isSelected = selectedExpertiseTags.includes(exp);
                return (
                  <button
                    key={exp}
                    type="button"
                    className={`chip ${isSelected ? 'active' : ''}`}
                    onClick={() => toggleExpertiseTag(exp)}
                  >
                    {exp}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Instructors Cards Grid */}
        {loading ? (
          <div className="loading-workspace-spinner">Loading instructors...</div>
        ) : filteredInstructors.length === 0 ? (
          <div className="empty-courses-card" style={{ marginTop: '2rem' }}>
            <User size={32} />
            <h2>No Instructors Found</h2>
            <p>Try searching for a different name or skill category.</p>
          </div>
        ) : (
          <div className="explore-instructors-grid">
            {filteredInstructors.map((inst, index) => {
              const cardAccents = ['accent-green', 'accent-purple', 'accent-blue', 'accent-orange'];
              const accentClass = cardAccents[index % cardAccents.length];

              const maxSkills = 2;
              const displaySkills = (inst.expertise || []).slice(0, maxSkills);
              const hasMoreSkills = (inst.expertise || []).length > maxSkills;
              const remainingSkillsCount = (inst.expertise || []).length - maxSkills;

              const formatNumber = (num) => {
                if (num >= 1000) {
                  return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
                }
                return num;
              };

              return (
                <div
                  key={inst._id}
                  className={`instructor-card ${accentClass}`}
                  role="button"
                  tabIndex={0}
                  aria-label={`View courses by ${inst.fullName}`}
                  onClick={() => handleViewCourses(inst._id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleViewCourses(inst._id);
                    }
                  }}
                  style={{ cursor: 'pointer' }}
                >


                  {/* Top Header Block: Horizontal Layout */}
                  <div className="instructor-card-header">
                    <div className="instructor-avatar-container">
                      <div className="instructor-avatar-bg-shape" />
                      <div className="instructor-avatar-wrapper">
                        <Avatar image={inst.avatar} name={inst.fullName} size="medium" />
                      </div>
                    </div>

                    <div className="instructor-header-info">
                      <div className="instructor-name-row">
                        <h3 className="instructor-name">{inst.fullName}</h3>
                        {inst.isVerified && (
                          <CheckCircle2 size={14} className="verified-icon" />
                        )}
                      </div>
                      <p className="instructor-designation">
                        {inst.designation || 'Expert Educator'}
                      </p>
                    </div>
                  </div>

                  {/* Skill Chips / Tags Row */}
                  <div className="instructor-skills-chips">
                    {displaySkills.length > 0 ? (
                      displaySkills.map((skill, idx) => (
                        <span key={idx} className="skill-chip">
                          {skill}
                        </span>
                      ))
                    ) : (
                      <span className="skill-chip empty">General Education</span>
                    )}
                    {hasMoreSkills && (
                      <span className="skill-chip more-count">
                        +{remainingSkillsCount}
                      </span>
                    )}
                  </div>

                  {/* Metrics Row: 3 Columns with vertical separators */}
                  <div className="instructor-metrics-row">
                    {/* Column 1: Rating */}
                    {inst.rating !== null && inst.rating !== undefined ? (
                      <div className="metric-col">
                        <div className="metric-value-wrapper">
                          <Star size={14} className="metric-icon star-icon" fill="currentColor" />
                          <span className="metric-value">{inst.rating.toFixed(1)}</span>
                        </div>
                        <span className="metric-label">({inst.ratingsCount || 0} reviews)</span>
                      </div>
                    ) : (
                      <div className="metric-col empty-rating">
                        <div className="metric-value-wrapper">
                          <Star size={14} className="metric-icon star-icon empty" />
                          <span className="metric-value">—</span>
                        </div>
                        <span className="metric-label">No ratings yet</span>
                      </div>
                    )}

                    {/* Column 2: Learners */}
                    <div className="metric-col">
                      <div className="metric-value-wrapper">
                        <Users size={14} className="metric-icon" />
                        <span className="metric-value">{formatNumber(inst.learnersCount || 0)}</span>
                      </div>
                      <span className="metric-label">Learners</span>
                    </div>

                    {/* Column 3: Courses */}
                    <div className="metric-col">
                      <div className="metric-value-wrapper">
                        <BookOpen size={14} className="metric-icon" />
                        <span className="metric-value">{inst.coursesCount || 0}</span>
                      </div>
                      <span className="metric-label">Courses</span>
                    </div>
                  </div>

                  {/* Short bio */}
                  <p className="instructor-bio-text">
                    {inst.bio || (inst.designation ? `${inst.fullName} is an educator on UpSkillr.` : '')}
                  </p>

                  {/* Footer Explore courses CTA button */}
                  <div className="instructor-card-footer">
                    <button
                      type="button"
                      className="btn btn-outline btn-block instructor-explore-courses-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleViewCourses(inst._id);
                      }}
                    >
                      <span>Explore Courses</span>
                      <ArrowRight size={14} className="arrow-icon" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default ExploreInstructors;
