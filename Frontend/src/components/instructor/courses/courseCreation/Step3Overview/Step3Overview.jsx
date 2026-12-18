import React, { useState, useEffect } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  Award,
  AlertCircle,
  Lightbulb,
  Check,
  FileText,
  GraduationCap,
  Sparkles,
  HelpCircle,
  Plus,
  Trash2,
  ChevronDown,
  ChevronUp,
  ShieldCheck,
  UserCheck
} from 'lucide-react';
import { DynamicTagInput } from '../Common/DynamicTagInput';
import { CertificatePreviewModal } from '../../../../common/CertificatePreviewModal';
import { API_BASE } from '../../../../../config/api';
import './Step3Overview.css';

export const Step3Overview = ({
  overviewData,
  onChange,
  onNext,
  onBack,
  onOpenPreview
}) => {
  const [errors, setErrors] = useState({});
  const [showOptionalFields, setShowOptionalFields] = useState(false);
  const [showCertPreview, setShowCertPreview] = useState(false);

  const storedUser = JSON.parse(sessionStorage.getItem('upskillr_user') || '{}');
  const [instructorInfo, setInstructorInfo] = useState({
    fullName: storedUser.fullName || 'UpSkillr Instructor',
    designation: storedUser.designation || 'Course Instructor'
  });

  useEffect(() => {
    if (!storedUser.designation) {
      const token = sessionStorage.getItem('upskillr_token');
      if (token) {
        fetch(`${API_BASE}/auth/instructor/profile`, {
          headers: { Authorization: `Bearer ${token}` },
          credentials: 'include'
        })
          .then(res => res.json())
          .then(data => {
            if (data.success && data.instructor) {
              setInstructorInfo({
                fullName: data.instructor.fullName || storedUser.fullName || 'UpSkillr Instructor',
                designation: data.instructor.designation || 'Course Instructor'
              });
            }
          })
          .catch(() => {});
      }
    }
  }, []);

  const validate = () => {
    const newErrors = {};
    if (!overviewData.fullDescription || !overviewData.fullDescription.trim()) {
      newErrors.fullDescription = 'Full course description is required.';
    } else if (overviewData.fullDescription.trim().length < 30) {
      newErrors.fullDescription = 'Please provide a more detailed description (at least 30 characters).';
    }

    if (!overviewData.prerequisites || overviewData.prerequisites.length === 0) {
      newErrors.prerequisites = 'Please specify at least one prerequisite (or add "No prior experience required").';
    }

    const validOutcomes = (overviewData.learningOutcomes || []).filter((o) => o && o.trim());
    if (validOutcomes.length === 0) {
      newErrors.learningOutcomes = 'Please add at least one learning outcome ("What You\'ll Learn").';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleNext = () => {
    if (validate()) {
      onNext();
    }
  };

  const handleAddFaq = () => {
    const faqs = overviewData.faqs || [];
    if (faqs.length >= 5) return;
    onChange({
      ...overviewData,
      faqs: [...faqs, { question: '', answer: '' }]
    });
  };

  const handleFaqChange = (index, field, value) => {
    const faqs = [...(overviewData.faqs || [])];
    faqs[index] = { ...faqs[index], [field]: value };
    onChange({ ...overviewData, faqs });
  };

  const handleRemoveFaq = (index) => {
    const faqs = (overviewData.faqs || []).filter((_, idx) => idx !== index);
    onChange({ ...overviewData, faqs });
  };

  return (
    <div className="step-overview-layout">
      {/* Left Form Column */}
      <div className="step-overview-form-col">
        <div className="step-overview-header">
          <span className="step-badge-tag">CREATE A COURSE</span>
          <h1 className="step-overview-heading">
            Shape Your <span className="accent-highlight">Course Overview</span>
          </h1>
          <p className="step-overview-subheading">
            Help learners understand what they'll gain from your course. A clear overview increases enrolments and sets the right expectations.
          </p>
        </div>

        <div className="overview-form-card">
          {/* Section 1: Full Course Description */}
          <div className="form-group">
            <div className="label-row">
              <label htmlFor="full-description" className="form-label">
                Full Course Description <span className="required-star">*</span>
              </label>
              <span className="char-count">
                {overviewData.fullDescription?.length || 0}/2000
              </span>
            </div>
            <p className="field-subnote">
              Write a detailed description about your course, including what it covers, who it is for, and why it's valuable.
            </p>

            <textarea
              id="full-description"
              rows={6}
              maxLength={2000}
              className={`form-textarea overview-desc-area ${errors.fullDescription ? 'input-error' : ''}`}
              placeholder="Write a detailed description about your course, including what it covers, who it is for, and why it's valuable..."
              value={overviewData.fullDescription || ''}
              onChange={(e) => {
                onChange({ ...overviewData, fullDescription: e.target.value });
                if (errors.fullDescription) setErrors({ ...errors, fullDescription: null });
              }}
            />
            {errors.fullDescription && (
              <span className="error-message">
                <AlertCircle size={14} /> {errors.fullDescription}
              </span>
            )}
          </div>

          {/* Prerequisites */}
          <div className="form-group">
            <label className="form-label">
              Prerequisites <span className="required-star">*</span>
            </label>
            <p className="field-subnote">
              Mention the skills, knowledge, or tools learners should have before taking this course.
            </p>
            <DynamicTagInput
              tags={overviewData.prerequisites || []}
              onChange={(prerequisites) => {
                onChange({ ...overviewData, prerequisites });
                if (errors.prerequisites) setErrors({ ...errors, prerequisites: null });
              }}
              placeholder="Add a prerequisite and press Enter..."
              maxTags={8}
            />
            {errors.prerequisites && (
              <span className="error-message">
                <AlertCircle size={14} /> {errors.prerequisites}
              </span>
            )}
          </div>

          {/* What You'll Learn */}
          <div className="form-group">
            <label className="form-label">
              What You'll Learn <span className="required-star">*</span>
            </label>
            <p className="field-subnote">
              Add 4–8 key learning outcomes. Be specific and learner-focused.
            </p>
            <DynamicTagInput
              tags={overviewData.learningOutcomes || []}
              onChange={(learningOutcomes) => {
                onChange({ ...overviewData, learningOutcomes });
                if (errors.learningOutcomes) setErrors({ ...errors, learningOutcomes: null });
              }}
              placeholder="Add a learning outcome and press Enter..."
              maxTags={12}
            />
            {errors.learningOutcomes && (
              <span className="error-message">
                <AlertCircle size={14} /> {errors.learningOutcomes}
              </span>
            )}
          </div>

          {/* Skills You'll Gain */}
          <div className="form-group">
            <label className="form-label">Skills You'll Gain</label>
            <p className="field-subnote">
              Add relevant skills that learners will develop after completing this course.
            </p>
            <DynamicTagInput
              tags={overviewData.skills || []}
              onChange={(skills) => onChange({ ...overviewData, skills })}
              placeholder="Add a skill and press Enter (e.g. React, UI/UX)..."
              maxTags={12}
            />
          </div>

          {/* Tech Stack / Tools */}
          <div className="form-group">
            <label className="form-label">Tech Stack / Tools</label>
            <p className="field-subnote">
              Mention the tools, frameworks, or technologies used in this course.
            </p>
            <DynamicTagInput
              tags={overviewData.techStack || []}
              onChange={(techStack) => onChange({ ...overviewData, techStack })}
              placeholder="Add a tool and press Enter (e.g. VS Code, Vite, Git)..."
              maxTags={12}
            />
          </div>

          {/* Certificate Settings */}
          <div className="certificate-settings-section">
            <div className="section-subtitle-wrap">
              <Award size={20} className="accent-green" />
              <h3 className="section-inner-heading">Certificate Settings</h3>
            </div>
            <p className="field-subnote">
              Configure whether learners receive an official UpSkillR course completion certificate upon finishing 100% of the course curriculum.
            </p>

            <div className="certificate-toggle-box">
              <div className="cert-left-meta">
                <label className="cert-switch" aria-label="Provide Course Completion Certificates">
                  <input
                    type="checkbox"
                    checked={overviewData.certificate === true}
                    onChange={(e) => onChange({ ...overviewData, certificate: e.target.checked })}
                  />
                  <span className="cert-slider" />
                </label>
                <div className="cert-icon-wrap">
                  <Award size={24} className="accent-green" />
                </div>
              </div>
              <div className="cert-text-wrap">
                <div className="cert-title-status-row">
                  <h4 className="cert-title">Provide Course Completion Certificates</h4>
                  <span className={`cert-status-pill ${overviewData.certificate === true ? 'status-enabled' : 'status-disabled'}`}>
                    {overviewData.certificate === true ? 'Enabled' : 'Disabled (Default)'}
                  </span>
                </div>
                <p className="cert-desc">
                  {overviewData.certificate === true
                    ? 'A verified UpSkillR course completion certificate will be automatically generated with QR verification when learners complete all lessons.'
                    : 'Learners can complete the course normally, but no certificate will be generated.'}
                </p>
              </div>
            </div>

            {/* If Certificate is Enabled: Show Instructor Profile Details & Live Certificate Preview */}
            {overviewData.certificate === true && (
              <div className="cert-enabled-details-box">
                <div className="cert-instructor-profile-row">
                  <div className="profile-chip-item">
                    <UserCheck size={16} className="profile-chip-icon" />
                    <span className="chip-label">Instructor Name:</span>
                    <strong className="chip-value">{instructorInfo.fullName}</strong>
                  </div>
                  <div className="profile-chip-item">
                    <ShieldCheck size={16} className="profile-chip-icon" />
                    <span className="chip-label">Designation:</span>
                    <strong className="chip-value">{instructorInfo.designation}</strong>
                  </div>
                </div>

                <div className="cert-signature-notice">
                  <span>
                    ✦ An authentic handwritten cursive signature will be automatically generated using your name. No signature image upload is required.
                  </span>
                </div>

                <div className="cert-preview-action-row">
                  <button
                    type="button"
                    className="btn-cert-preview-trigger"
                    onClick={() => setShowCertPreview(true)}
                  >
                    <Eye size={16} />
                    <span>Preview Learner Certificate</span>
                  </button>
                  <span className="cert-preview-hint">
                    Includes your name, designation, cursive signature & verification QR code.
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Syllabus Preview Banner */}
          <div className="syllabus-preview-banner">
            <div className="syllabus-banner-icon">
              <FileText size={22} />
            </div>
            <div className="syllabus-banner-text">
              <h4>Syllabus will be generated later</h4>
              <p>
                Once you add modules and lessons in the Curriculum step, a detailed syllabus will be created and shown here automatically.
              </p>
            </div>
          </div>

          {/* Optional Enhancement Accordion */}
          <div className="optional-accordion-section">
            <button
              type="button"
              className="accordion-toggle-btn"
              onClick={() => setShowOptionalFields(!showOptionalFields)}
            >
              <span>Optional Profile, Audience & FAQ Enhancements</span>
              {showOptionalFields ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
            </button>

            {showOptionalFields && (
              <div className="optional-fields-container">
                {/* Instructor Message */}
                <div className="form-group">
                  <label className="form-label">Personal Message to Learners</label>
                  <textarea
                    rows={2}
                    className="form-textarea"
                    placeholder="A brief personal greeting or encouragement for prospective learners..."
                    value={overviewData.instructorMessage || ''}
                    onChange={(e) => onChange({ ...overviewData, instructorMessage: e.target.value })}
                  />
                </div>

                {/* FAQs */}
                <div className="form-group">
                  <div className="label-row">
                    <label className="form-label">
                      Frequently Asked Questions (FAQs) ({(overviewData.faqs || []).length}/5)
                    </label>
                    <button
                      type="button"
                      className="add-faq-btn"
                      onClick={handleAddFaq}
                      disabled={(overviewData.faqs || []).length >= 5}
                      title={(overviewData.faqs || []).length >= 5 ? 'Maximum 5 FAQs allowed' : 'Add FAQ'}
                    >
                      <Plus size={14} />
                      <span>Add FAQ</span>
                    </button>
                  </div>
                  {(overviewData.faqs || []).length >= 5 && (
                    <p className="field-subnote" role="status">
                      You can add a maximum of 5 FAQs per course.
                    </p>
                  )}
                  {(overviewData.faqs || []).map((faq, fIdx) => (
                    <div key={fIdx} className="faq-edit-row">
                      <div className="faq-question-header-row">
                        <input
                          type="text"
                          className="form-input"
                          placeholder="Question"
                          value={faq.question}
                          onChange={(e) => handleFaqChange(fIdx, 'question', e.target.value)}
                        />
                        <button
                          type="button"
                          className="delete-faq-btn"
                          onClick={() => handleRemoveFaq(fIdx)}
                          title="Delete FAQ"
                          aria-label="Delete FAQ"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                      <textarea
                        rows={2}
                        className="form-textarea"
                        placeholder="Answer"
                        value={faq.answer}
                        onChange={(e) => handleFaqChange(fIdx, 'answer', e.target.value)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Navigation Footer */}
        <div className="step-actions-footer">
          <button type="button" className="btn-secondary-action" onClick={onBack}>
            <ArrowLeft size={18} />
            <span>Back</span>
          </button>
          <div className="footer-right-actions">
            <button
              type="button"
              className="btn-preview-action"
              onClick={onOpenPreview}
              title="Check how learners will see your overview"
            >
              <Eye size={16} />
              <span>Preview Overview</span>
            </button>
            <button type="button" className="btn-primary-action" onClick={handleNext}>
              <span>Next Step</span>
              <ArrowRight size={18} />
            </button>
          </div>
        </div>
      </div>

      {/* Right Sidebar Guidance Column (matching Image 4) */}
      <aside className="step-overview-sidebar-col">
        {/* Illustration & Quote Card */}
        <div className="illustration-quote-card">
          <div className="vector-illustration-box">
            <div className="stacked-books-mockup">
              <span className="book-spine spine-plan">Plan</span>
              <span className="book-spine spine-create">Create</span>
              <span className="book-spine spine-teach">Teach</span>
              <span className="book-spine spine-inspire">Inspire</span>
            </div>
            <div className="avatar-working-graphic">
              <div className="graphic-lightbulb">💡</div>
              <div className="graphic-laptop">💻</div>
            </div>
          </div>
          <p className="illustration-quote">
            "A well-written overview helps the right learners find you."
          </p>
          <span className="quote-author">— UpSkillr</span>
        </div>

        {/* Tips Card */}
        <div className="guidance-card tips-card-bordered">
          <div className="guidance-card-header">
            <Lightbulb size={20} className="guidance-icon" />
            <h3>Tips for a great course overview</h3>
          </div>
          <ul className="guidance-check-list">
            <li>
              <Check size={16} className="tip-check-icon" />
              <span>Be clear and specific about what the course covers</span>
            </li>
            <li>
              <Check size={16} className="tip-check-icon" />
              <span>Highlight the key benefits for learners</span>
            </li>
            <li>
              <Check size={16} className="tip-check-icon" />
              <span>Mention any prerequisites (if needed)</span>
            </li>
            <li>
              <Check size={16} className="tip-check-icon" />
              <span>Use simple and easy-to-understand language</span>
            </li>
            <li>
              <Check size={16} className="tip-check-icon" />
              <span>Add relevant skills and tools</span>
            </li>
            <li>
              <Check size={16} className="tip-check-icon" />
              <span>Keep it honest and realistic</span>
            </li>
            <li>
              <Check size={16} className="tip-check-icon" />
              <span>A clear overview builds trust and increases enrolments</span>
            </li>
          </ul>
        </div>

        {/* Inspirational Card */}
        <div className="inspirational-quote-card">
          <div className="inspirational-icon">
            <GraduationCap size={24} />
          </div>
          <p className="inspirational-text">
            "Education is not just about learning skills, it's about creating opportunities."
          </p>
          <span className="inspirational-subtext">
            Start building a brighter future for learners around the world.
          </span>
          <div className="inspirational-bar" />
        </div>

        {/* Hand-drawn Doodles */}
        <div className="doodle-sidebar-note">
          <span>Share Your Knowledge Empower Many ✦</span>
        </div>
      </aside>

      {/* Certificate Preview Modal */}
      <CertificatePreviewModal
        isOpen={showCertPreview}
        onClose={() => setShowCertPreview(false)}
        courseTitle={overviewData.title || overviewData.fullDescription?.slice(0, 40) || 'Course Completion'}
        instructorName={instructorInfo.fullName}
        instructorDesignation={instructorInfo.designation}
      />
    </div>
  );
};
