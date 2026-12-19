import React, { useState, useEffect, useRef } from 'react';
import { useTheme } from '../../../context/ThemeContext';
import { useToast } from '../../../context/ToastContext';
import './InstructorApplication.css';
import {
  BookOpen,
  User,
  Briefcase,
  GraduationCap,
  Award,
  Video,
  FileText,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Save,
  LogOut,
  RefreshCw,
  Upload,
  Trash2,
  ExternalLink,
  Plus,
  X,
  Edit2,
  Check,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Loader2
} from 'lucide-react';

import { SearchableSelect } from '../../common/SearchableSelect/SearchableSelect';
import { LogoutModal } from '../../common/LogoutModal/LogoutModal';
import { ALL_COUNTRIES, DEFAULT_COUNTRY, findCountryByNameOrCode } from '../../../utils/countryData';
import { API_BASE, BACKEND_URL } from '../../../config/api';
import {
  MAX_SAMPLE_VIDEO_LINKS,
  getSampleVideoHostLabel,
  resolveSampleVideoLinks,
  validateSampleVideoLinksClient
} from '../../../utils/sampleVideoLinks';

const API_BASE_URL = `${API_BASE}/instructor/application`;

// Helper to format file size in KB or MB
const formatFileSize = (bytes) => {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

// Clean Predefined Options - Comprehensive, Scalable Modern Title Catalog
const PROFESSIONAL_TITLE_OPTIONS = [
  // Software Engineering & Architecture
  'Software Engineer',
  'Senior Software Engineer',
  'Lead Software Engineer',
  'Staff Software Engineer',
  'Principal Software Engineer',
  'Software Developer',
  'Full Stack Developer',
  'Senior Full Stack Developer',
  'Frontend Developer',
  'Senior Frontend Developer',
  'Backend Developer',
  'Senior Backend Developer',
  'Web Developer',
  'Software Architect',
  'Solutions Architect',
  'Enterprise Architect',
  'System Architect',
  'Systems Engineer',
  'Embedded Systems Engineer',
  'Firmware Engineer',

  // Mobile, Game & Web3 Development
  'Mobile App Developer',
  'iOS Developer',
  'Android Developer',
  'React Native Developer',
  'Flutter Developer',
  'Game Developer',
  'Unity / Unreal Developer',
  'AR/VR Developer',
  'Blockchain Developer',
  'Web3 Engineer',

  // AI, Machine Learning & Data
  'AI Engineer',
  'AI/ML Engineer',
  'Machine Learning Engineer',
  'Senior Machine Learning Engineer',
  'Deep Learning Specialist',
  'Computer Vision Engineer',
  'NLP Engineer',
  'Generative AI Specialist',
  'Prompt Engineer',
  'Data Scientist',
  'Senior Data Scientist',
  'Lead Data Scientist',
  'Data Analyst',
  'Senior Data Analyst',
  'Data Engineer',
  'Senior Data Engineer',
  'Big Data Engineer',
  'Database Administrator (DBA)',
  'Database Engineer',
  'Business Intelligence (BI) Developer',
  'BI Analyst',

  // Cloud, Infrastructure & DevOps
  'Cloud Engineer',
  'Cloud Architect',
  'AWS Solutions Architect',
  'Azure Solutions Architect',
  'GCP Cloud Architect',
  'DevOps Engineer',
  'Senior DevOps Engineer',
  'DevSecOps Engineer',
  'Site Reliability Engineer (SRE)',
  'Platform Engineer',
  'Infrastructure Engineer',
  'Kubernetes Administrator',

  // Cybersecurity & Networks
  'Cybersecurity Engineer',
  'Information Security Analyst',
  'Penetration Tester / Ethical Hacker',
  'Security Architect',
  'Network Engineer',
  'Network Administrator',
  'Systems Administrator',

  // Quality, Testing & Technical Writing
  'QA Engineer',
  'QA Automation Engineer',
  'Software Development Engineer in Test (SDET)',
  'Technical Writer',
  'Developer Advocate',
  'Developer Relations (DevRel)',

  // Product, Design & Leadership
  'UI/UX Designer',
  'Senior UI/UX Designer',
  'Product Designer',
  'UX Researcher',
  'Technical Product Manager',
  'Product Manager',
  'Engineering Manager',
  'Director of Engineering',
  'Chief Technology Officer (CTO)',
  'Scrum Master',
  'Agile Coach',

  // Academia, Research & Education
  'Professor',
  'Associate Professor',
  'Assistant Professor',
  'Adjunct Professor',
  'Lecturer',
  'Senior Lecturer',
  'Academic Instructor',
  'Corporate Trainer',
  'Technical Trainer',
  'Technology Instructor',
  'Coding Bootcamp Instructor',
  'Researcher',
  'Research Scientist',
  'Postdoctoral Researcher',
  'Doctoral Researcher / PhD Scholar',

  // Custom / Other
  'Other (Specify Custom Title)',
  'Other'
];

const HIGHEST_DEGREE_OPTIONS = [
  'High School',
  'Diploma',
  'Associate Degree',
  "Bachelor's Degree",
  "Master's Degree",
  'Postgraduate Diploma',
  'Doctorate / PhD',
  'Other'
];

const FIELD_OF_STUDY_OPTIONS = [
  'Computer Science',
  'Computer Engineering',
  'Information Technology',
  'Artificial Intelligence',
  'Machine Learning',
  'Data Science',
  'Data Analytics',
  'Electronics Engineering',
  'Electrical Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Software Engineering',
  'Cybersecurity',
  'Mathematics',
  'Statistics',
  'Physics',
  'Business Administration',
  'Commerce',
  'Finance',
  'Design',
  'Education',
  'Other'
];

const TEACHING_STYLE_OPTIONS = [
  'Live Interactive Classes',
  'Practical / Hands-on Learning',
  'Project-Based Learning',
  'Video Lectures',
  'Workshops',
  'Case Studies',
  'Discussion-Based Learning',
  'Self-Paced Learning',
  'Other'
];

const PRIMARY_CATEGORY_OPTIONS = [
  'Web Development',
  'Data Science & AI',
  'Artificial Intelligence & Machine Learning',
  'Mobile Development',
  'Cloud Computing & DevOps',
  'Cybersecurity',
  'UI/UX Design',
  'Software Engineering & Architecture',
  'Database Management & Data Engineering',
  'Game Development & 3D Modeling',
  'Blockchain & Web3',
  'Product Management',
  'Business & Entrepreneurship',
  'Digital Marketing & SEO',
  'Finance & Accounting',
  'Graphic Design & Illustration',
  'Video Editing & Animation',
  'IT, Networking & Systems Administration',
  'Personal Development & Leadership',
  'Other'
];

const YEARS_EXPERIENCE_OPTIONS = [
  '1 - 3 Years',
  '3 - 5 Years',
  '5 - 10 Years',
  '10+ Years'
];

const PRIOR_EXPERIENCE_OPTIONS = [
  'Yes, online & offline',
  'Yes, online courses only',
  'Yes, university / classroom bootcamp',
  'No prior formal teaching (First time educator)'
];

const TARGET_LEVEL_OPTIONS = [
  'Beginner to Intermediate',
  'Absolute Beginners',
  'Advanced Professionals',
  'All Levels'
];

const POPULAR_SKILLS = [
  'React',
  'React.js',
  'React Native',
  'Node.js',
  'JavaScript',
  'TypeScript',
  'Python',
  'Java',
  'C++',
  'C#',
  'Go',
  'Rust',
  'HTML5 / CSS3',
  'Tailwind CSS',
  'Next.js',
  'Vue.js',
  'Angular',
  'Express.js',
  'MongoDB',
  'PostgreSQL',
  'MySQL',
  'Redis',
  'GraphQL',
  'REST API',
  'Docker',
  'Kubernetes',
  'AWS',
  'Google Cloud',
  'Azure',
  'Git & GitHub',
  'CI/CD',
  'Data Structures & Algorithms',
  'Machine Learning',
  'Deep Learning',
  'TensorFlow',
  'PyTorch',
  'Data Science',
  'Pandas / NumPy',
  'Cybersecurity',
  'UI/UX Design',
  'Figma',
  'System Design',
  'Microservices',
  'Spring Boot',
  'Django',
  'FastAPI',
  'Flutter',
  'Swift',
  'Kotlin'
];

// Helper to compute missing required field names per section for the Review page
const getSectionMissingDetails = (formData) => {
  const missing = {
    personalInfo: [],
    professionalInfo: [],
    education: [],
    teachingExperience: [],
    coursesExpertise: [],
    documents: []
  };

  const pInfo = formData.personalInfo || {};
  const profInfo = formData.professionalInfo || {};
  const eduInfo = formData.education || {};
  const teachInfo = formData.teachingExperience || {};
  const courseInfo = formData.coursesExpertise || {};
  const docInfo = formData.documents || {};

  // 1. Personal Information
  const selectedCountry = findCountryByNameOrCode(pInfo.country, pInfo.countryCode);
  const phoneDigits = (pInfo.phone || '').replace(/\D/g, '');

  if (!pInfo.fullName?.trim()) missing.personalInfo.push('Full Name');
  if (!pInfo.email?.trim()) missing.personalInfo.push('Email');
  if (!pInfo.phone?.trim()) {
    missing.personalInfo.push('Phone Number');
  } else if (phoneDigits.length < selectedCountry.minLength || phoneDigits.length > selectedCountry.maxLength) {
    missing.personalInfo.push(`Phone Number (${selectedCountry.maxLength} digits required for ${selectedCountry.name})`);
  }
  const isOtherTitle =
    pInfo.professionalTitle === 'Other' ||
    pInfo.professionalTitle === 'Other (Specify Custom Title)' ||
    pInfo.professionalTitle?.toLowerCase().startsWith('other');
  if (!pInfo.professionalTitle?.trim() || (isOtherTitle && !pInfo.professionalTitleOther?.trim())) {
    missing.personalInfo.push('Professional Title');
  }
  if (!pInfo.bio?.trim()) missing.personalInfo.push('Short Instructor Bio');

  // 2. Professional Information
  if (!profInfo.currentRole?.trim()) missing.professionalInfo.push('Current Role');
  if (!profInfo.yearsOfExperience?.trim()) missing.professionalInfo.push('Years of Experience');
  if (!profInfo.keySkills || profInfo.keySkills.length === 0) missing.professionalInfo.push('Key Skills');

  // 3. Education
  if (!eduInfo.degree?.trim() || (eduInfo.degree === 'Other' && !eduInfo.degreeOther?.trim())) missing.education.push('Highest Degree');
  if (eduInfo.fieldOfStudy === 'Other' && !eduInfo.fieldOfStudyOther?.trim()) missing.education.push('Field of Study');
  if (!eduInfo.institution?.trim()) missing.education.push('Institution');

  // 4. Teaching Experience
  const primaryStyles = teachInfo.primaryTeachingStyles || [];
  if (!teachInfo.priorExperience?.trim()) missing.teachingExperience.push('Prior Experience');
  if (primaryStyles.length === 0 || (primaryStyles.includes('Other') && !teachInfo.primaryTeachingStyleOther?.trim())) {
    missing.teachingExperience.push('Teaching Style');
  }
  const rawSampleLinks =
    Array.isArray(teachInfo.sampleVideoLinks) && teachInfo.sampleVideoLinks.length > 0
      ? teachInfo.sampleVideoLinks
      : resolveSampleVideoLinks(teachInfo);
  const sampleVideoCheck = validateSampleVideoLinksClient(rawSampleLinks);
  if (!sampleVideoCheck.ok) {
    missing.teachingExperience.push(
      sampleVideoCheck.validLinks.length === 0 ? 'Sample Video Link' : 'Valid Sample Video Links'
    );
  }

  // 5. Courses & Expertise
  if (!courseInfo.primaryCategory?.trim() || (courseInfo.primaryCategory === 'Other' && !courseInfo.primaryCategoryOther?.trim())) {
    missing.coursesExpertise.push('Primary Category');
  }

  // 6. Documents
  if (!docInfo.idDocumentRef?.trim() && !docInfo.resume?.url) {
    missing.documents.push('Resume or Identity Document');
  }

  return missing;
};

const getSectionValidationErrors = (formData) => {
  const missing = getSectionMissingDetails(formData);
  return {
    personalInfo: missing.personalInfo.length > 0,
    professionalInfo: missing.professionalInfo.length > 0,
    education: missing.education.length > 0,
    teachingExperience: missing.teachingExperience.length > 0,
    coursesExpertise: missing.coursesExpertise.length > 0,
    documents: missing.documents.length > 0
  };
};

export const InstructorApplication = ({ user, onLogout }) => {
  const { theme } = useTheme();
  const { toast } = useToast();

  // Active step state (1 to 7)
  const [activeStep, setActiveStep] = useState(1);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [autoSaveStatus, setAutoSaveStatus] = useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [sampleVideoErrors, setSampleVideoErrors] = useState({});
  const [sampleVideoTouched, setSampleVideoTouched] = useState(false);
  const sampleVideoInputRefs = useRef([]);
  const pendingSampleVideoFocusRef = useRef(null);
  const [appStatus, setAppStatus] = useState(user?.applicationStatus || 'not_started');
  const [accountStatus, setAccountStatus] = useState(user?.accountStatus || 'active');
  const [adminFeedback, setAdminFeedback] = useState({
    changesRequestedReason: '',
    changesRequestedAt: null,
    rejectionReason: '',
    rejectedAt: null,
    submittedAt: null
  });
  const [photoLoadError, setPhotoLoadError] = useState(false);

  // Native OS file picker refs
  const photoInputRef = useRef(null);
  const resumeInputRef = useRef(null);
  const certFileInputRef = useRef(null);

  // Skill Tag Input State & Dropdown Visibility
  const [skillInputValue, setSkillInputValue] = useState('');
  const [isSkillDropdownOpen, setIsSkillDropdownOpen] = useState(false);

  // Certification Modal State
  const [showCertModal, setShowCertModal] = useState(false);
  const [editingCertIndex, setEditingCertIndex] = useState(null);
  const [certUploading, setCertUploading] = useState(false);
  const [certModalError, setCertModalError] = useState('');
  // In-App Document / Certificate Viewer State (Pure Canvas / Image — Guarantees No File Downloads)
  const [pdfPreview, setPdfPreview] = useState({
    isOpen: false,
    url: '',
    title: '',
    isPdf: false,
    isImage: false
  });
  const [pdfNumPages, setPdfNumPages] = useState(1);
  const [pdfPageNum, setPdfPageNum] = useState(1);
  const [pdfScale, setPdfScale] = useState(1.15);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const pdfCanvasRef = useRef(null);
  const pdfDocRef = useRef(null);
  const renderTaskRef = useRef(null);
  const [certForm, setCertForm] = useState({
    name: '',
    issuingOrganization: '',
    issueDate: '',
    expirationDate: '',
    doesNotExpire: false,
    credentialId: '',
    credentialUrl: '',
    certificateFile: {
      url: '',
      originalName: '',
      size: 0,
      mimeType: ''
    }
  });

  // Main Form Data State
  const [formData, setFormData] = useState({
    personalInfo: {
      fullName: user?.fullName || '',
      email: user?.email || '',
      country: 'India',
      countryCode: '+91',
      phone: '',
      professionalTitle: '',
      professionalTitleOther: '',
      bio: '',
      photoUrl: user?.avatar || ''
    },
    professionalInfo: {
      currentRole: '',
      organization: '',
      yearsOfExperience: '1 - 3 Years',
      linkedinUrl: '',
      websiteUrl: '',
      keySkills: []
    },
    education: {
      degree: '',
      degreeOther: '',
      fieldOfStudy: '',
      fieldOfStudyOther: '',
      institution: '',
      graduationYear: ''
    },
    teachingExperience: {
      priorExperience: 'Yes, online & offline',
      targetStudentLevel: 'Beginner to Intermediate',
      primaryTeachingStyles: [],
      primaryTeachingStyleOther: '',
      sampleVideoLinks: [''],
      sampleVideoUrl: ''
    },
    coursesExpertise: {
      primaryCategory: 'Web Development',
      primaryCategoryOther: '',
      certifications: []
    },
    documents: {
      idDocumentRef: '',
      resume: {
        url: '',
        originalName: '',
        size: 0,
        mimeType: ''
      },
      additionalNotes: ''
    }
  });

  const navigate = (path) => {
    window.history.pushState({}, '', path);
    window.dispatchEvent(new CustomEvent('upskillr_navigate', { detail: { path } }));
  };

  // Fetch initial application data on mount
  useEffect(() => {
    fetchApplicationData();
  }, []);

  const fetchApplicationData = async () => {
    setLoading(true);
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(API_BASE_URL, {
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();

      if (data.success && data.application) {
        const app = data.application;
        const resolvedStatus = data.applicationStatus || app.applicationStatus || 'not_started';
        const resolvedAccountStatus = data.accountStatus || 'active';

        setAppStatus(resolvedStatus);
        setAccountStatus(resolvedAccountStatus);
        setAdminFeedback({
          changesRequestedReason: data.changesRequestedReason || app.changesRequestedReason || '',
          changesRequestedAt: data.changesRequestedAt || app.changesRequestedAt || null,
          rejectionReason: data.rejectionReason || app.rejectionReason || '',
          rejectedAt: data.rejectedAt || app.rejectedAt || null,
          submittedAt: app.submittedAt || null
        });

        try {
          const stored = sessionStorage.getItem('upskillr_user');
          if (stored) {
            const u = JSON.parse(stored);
            if (u.applicationStatus !== resolvedStatus || u.accountStatus !== resolvedAccountStatus) {
              u.applicationStatus = resolvedStatus;
              u.accountStatus = resolvedAccountStatus;
              sessionStorage.setItem('upskillr_user', JSON.stringify(u));
              window.dispatchEvent(new Event('upskillr_user_updated'));
            }
          }
        } catch (_) {}

        if (resolvedAccountStatus === 'paused') {
          setLoading(false);
          return;
        }

        // Only approved, non-paused instructors enter Instructor Dashboard
        if (resolvedStatus === 'approved') {
          navigate('/instructor/dashboard');
          return;
        }

        let parsedSkills = [];
        if (Array.isArray(app.professionalInfo?.keySkills)) {
          parsedSkills = app.professionalInfo.keySkills;
        } else if (typeof app.professionalInfo?.keySkills === 'string') {
          parsedSkills = app.professionalInfo.keySkills
            ? app.professionalInfo.keySkills.split(',').map((s) => s.trim()).filter(Boolean)
            : [];
        }

        let primStyles = [];
        if (Array.isArray(app.teachingExperience?.primaryTeachingStyles)) {
          primStyles = app.teachingExperience.primaryTeachingStyles;
        } else if (app.teachingExperience?.primaryTeachingStyle) {
          primStyles = [app.teachingExperience.primaryTeachingStyle];
        }

        const hydratedSampleLinks = resolveSampleVideoLinks(app.teachingExperience);

        setFormData({
          personalInfo: {
            fullName: app.personalInfo?.fullName || user?.fullName || '',
            email: app.personalInfo?.email || user?.email || '',
            country: app.personalInfo?.country || 'India',
            countryCode: app.personalInfo?.countryCode || '+91',
            phone: app.personalInfo?.phone || '',
            professionalTitle: app.personalInfo?.professionalTitle || '',
            professionalTitleOther: app.personalInfo?.professionalTitleOther || '',
            bio: app.personalInfo?.bio || '',
            photoUrl: app.personalInfo?.photoUrl || user?.avatar || ''
          },
          professionalInfo: {
            currentRole: app.professionalInfo?.currentRole || '',
            organization: app.professionalInfo?.organization || '',
            yearsOfExperience: app.professionalInfo?.yearsOfExperience,
            linkedinUrl: app.professionalInfo?.linkedinUrl || '',
            websiteUrl: app.professionalInfo?.websiteUrl || '',
            keySkills: parsedSkills
          },
          education: {
            degree: app.education?.degree || '',
            degreeOther: app.education?.degreeOther || '',
            fieldOfStudy: app.education?.fieldOfStudy || '',
            fieldOfStudyOther: app.education?.fieldOfStudyOther || '',
            institution: app.education?.institution || '',
            graduationYear: app.education?.graduationYear || ''
          },
          teachingExperience: {
            priorExperience: app.teachingExperience?.priorExperience,
            targetStudentLevel: app.teachingExperience?.targetStudentLevel,
            primaryTeachingStyles: primStyles,
            primaryTeachingStyleOther: app.teachingExperience?.primaryTeachingStyleOther || '',
            sampleVideoLinks: hydratedSampleLinks.length > 0 ? hydratedSampleLinks : [''],
            sampleVideoUrl: hydratedSampleLinks[0] || ''
          },
          coursesExpertise: {
            primaryCategory: app.coursesExpertise?.primaryCategory,
            primaryCategoryOther: app.coursesExpertise?.primaryCategoryOther || '',
            certifications: Array.isArray(app.coursesExpertise?.certifications)
              ? app.coursesExpertise.certifications
              : []
          },
          documents: {
            idDocumentRef: app.documents?.idDocumentRef || '',
            resume: {
              url: app.documents?.resume?.url || '',
              originalName: app.documents?.resume?.originalName || '',
              size: app.documents?.resume?.size || 0,
              mimeType: app.documents?.resume?.mimeType || ''
            },
            additionalNotes: app.documents?.additionalNotes || ''
          }
        });

        if (app.currentSection && app.currentSection >= 1 && app.currentSection <= 7) {
          setActiveStep(app.currentSection);
        }
      }
    } catch (err) {
      console.error('Failed to load application data:', err);
      toast.error('Could not load application data from server.');
    } finally {
      setLoading(false);
    }
  };

  // Build safe payload (trim sampleVideoLinks, drop empty extra rows, avoid failing silent draft save on mid-typing URLs)
  const buildDraftPayload = (dataObj) => {
    const teach = dataObj?.teachingExperience || {};
    const rawLinks = Array.isArray(teach.sampleVideoLinks) ? teach.sampleVideoLinks : [];
    const nonEmptyTrimmed = rawLinks
      .filter((v) => typeof v === 'string')
      .map((v) => v.trim())
      .filter(Boolean);

    const nextTeach = { ...teach };
    delete nextTeach.sampleVideoLinks;
    delete nextTeach.sampleVideoUrl;

    if (nonEmptyTrimmed.length === 0) {
      nextTeach.sampleVideoLinks = [];
      nextTeach.sampleVideoUrl = '';
    } else {
      const check = validateSampleVideoLinksClient(nonEmptyTrimmed);
      if (check.ok) {
        nextTeach.sampleVideoLinks = check.validLinks;
        nextTeach.sampleVideoUrl = check.validLinks[0] || '';
      }
    }

    return {
      ...dataObj,
      teachingExperience: nextTeach
    };
  };

  // Focus newly added sample video row after render
  useEffect(() => {
    if (pendingSampleVideoFocusRef.current !== null) {
      const targetIdx = pendingSampleVideoFocusRef.current;
      pendingSampleVideoFocusRef.current = null;
      const el = sampleVideoInputRefs.current[targetIdx];
      if (el && typeof el.focus === 'function') {
        el.focus();
      }
    }
  }, [formData.teachingExperience.sampleVideoLinks]);

  // Continuous Auto-Save Function
  const saveToServer = async (updatedData, stepToSave) => {
    setAutoSaveStatus('saving');
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const payload = buildDraftPayload(updatedData);
      const response = await fetch(API_BASE_URL, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          ...payload,
          currentSection: stepToSave || activeStep
        })
      });

      const data = await response.json();
      if (response.ok && data.success) {
        if (data.user) {
          const storedUser = sessionStorage.getItem('upskillr_user');
          if (storedUser) {
            try {
              const u = JSON.parse(storedUser);
              let changed = false;
              if (data.user.fullName && u.fullName !== data.user.fullName) {
                u.fullName = data.user.fullName;
                changed = true;
              }
              if (data.user.avatar !== undefined && u.avatar !== data.user.avatar) {
                u.avatar = data.user.avatar;
                changed = true;
              }
              if (data.user.applicationStatus && u.applicationStatus !== data.user.applicationStatus) {
                u.applicationStatus = data.user.applicationStatus;
                changed = true;
              }
              if (changed) {
                sessionStorage.setItem('upskillr_user', JSON.stringify(u));
                window.dispatchEvent(new Event('upskillr_user_updated'));
              }
            } catch (err) {}
          }
        }
        setAutoSaveStatus('saved');
        setTimeout(() => {
          setAutoSaveStatus('idle');
        }, 2000);
      } else {
        setAutoSaveStatus('error');
      }
    } catch (err) {
      console.error('Auto-save error:', err);
      setAutoSaveStatus('error');
    }
  };

  // Debounced Auto-Save Handler
  const debounceTimerRef = useRef(null);

  const handleInputChange = (section, field, value) => {
    const updated = {
      ...formData,
      [section]: {
        ...formData[section],
        [field]: value
      }
    };
    setFormData(updated);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      saveToServer(updated, activeStep);
    }, 1000);
  };

  // Country Selection Handler
  const handleCountrySelect = (countryName, countryObj) => {
    const selected = countryObj || findCountryByNameOrCode(countryName);
    const country = selected.name;
    const countryCode = selected.callingCode;

    // Truncate phone to new country limit
    const digitsOnly = formData.personalInfo.phone.replace(/\D/g, '');
    const maxLen = selected.maxLength || 10;
    const truncatedPhone = digitsOnly.slice(0, maxLen);

    const updatedPersonalInfo = {
      ...formData.personalInfo,
      country,
      countryCode,
      phone: truncatedPhone
    };

    const updated = {
      ...formData,
      personalInfo: updatedPersonalInfo
    };
    setFormData(updated);

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      saveToServer(updated, activeStep);
    }, 800);
  };

  // Phone Input Handler — Accepts Digits Only & Enforces Strict Country Max Length
  const handlePhoneInputChange = (e) => {
    const rawVal = e.target.value;
    const digitsOnly = rawVal.replace(/\D/g, '');

    const selectedCountry = findCountryByNameOrCode(
      formData.personalInfo.country,
      formData.personalInfo.countryCode
    );
    const maxLen = selectedCountry.maxLength || 10;

    // Reject extra digits during typing
    const boundedValue = digitsOnly.slice(0, maxLen);

    handleInputChange('personalInfo', 'phone', boundedValue);
  };

  // Primary Teaching Style Checkbox Toggle (Single Checkbox Group - Multiple Selections Allowed)
  const handlePrimaryStyleToggle = (style) => {
    const currentStyles = formData.teachingExperience.primaryTeachingStyles || [];
    let updatedStyles = [];

    if (currentStyles.includes(style)) {
      updatedStyles = currentStyles.filter((s) => s !== style);
    } else {
      updatedStyles = [...currentStyles, style];
    }

    const updatedTeachExp = {
      ...formData.teachingExperience,
      primaryTeachingStyles: updatedStyles,
      primaryTeachingStyleOther: updatedStyles.includes('Other')
        ? formData.teachingExperience.primaryTeachingStyleOther
        : ''
    };

    const updated = {
      ...formData,
      teachingExperience: updatedTeachExp
    };
    setFormData(updated);

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      saveToServer(updated, activeStep);
    }, 800);
  };

  // Dynamic Sample Video Links Handlers (min 1, max 10)
  const syncSampleVideoErrors = (nextLinks, { forceAll = false, editedIndex = null } = {}) => {
    const check = validateSampleVideoLinksClient(nextLinks);
    if (forceAll || sampleVideoTouched) {
      setSampleVideoErrors(check.rowErrors);
      return check;
    }

    setSampleVideoErrors((prev) => {
      const nextErrs = {};
      nextLinks.forEach((val, idx) => {
        const trimmed = String(val || '').trim();
        if (check.rowErrors[idx] && (trimmed.length > 0 || idx === editedIndex || prev[idx])) {
          // Only show empty-row-0 error after interaction/blur/submit, not before typing
          if (idx === 0 && !trimmed && !prev[idx] && editedIndex !== 0) return;
          nextErrs[idx] = check.rowErrors[idx];
        }
      });
      return nextErrs;
    });
    return check;
  };

  const handleSampleVideoChange = (index, value) => {
    const currentLinks = Array.isArray(formData.teachingExperience.sampleVideoLinks) && formData.teachingExperience.sampleVideoLinks.length > 0
      ? [...formData.teachingExperience.sampleVideoLinks]
      : [''];
    currentLinks[index] = value;

    const firstNonEmpty = currentLinks.map((v) => v.trim()).find(Boolean) || '';
    const updated = {
      ...formData,
      teachingExperience: {
        ...formData.teachingExperience,
        sampleVideoLinks: currentLinks,
        sampleVideoUrl: firstNonEmpty
      }
    };
    setFormData(updated);
    syncSampleVideoErrors(currentLinks, { editedIndex: index });

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      saveToServer(updated, activeStep);
    }, 900);
  };

  const handleSampleVideoBlur = (index) => {
    const currentLinks = Array.isArray(formData.teachingExperience.sampleVideoLinks) && formData.teachingExperience.sampleVideoLinks.length > 0
      ? formData.teachingExperience.sampleVideoLinks
      : [''];
    syncSampleVideoErrors(currentLinks, { editedIndex: index });
  };

  const handleAddSampleVideo = () => {
    const currentLinks = Array.isArray(formData.teachingExperience.sampleVideoLinks) && formData.teachingExperience.sampleVideoLinks.length > 0
      ? [...formData.teachingExperience.sampleVideoLinks]
      : [''];
    if (currentLinks.length >= MAX_SAMPLE_VIDEO_LINKS) return;

    const nextLinks = [...currentLinks, ''];
    pendingSampleVideoFocusRef.current = nextLinks.length - 1;
    setFormData({
      ...formData,
      teachingExperience: {
        ...formData.teachingExperience,
        sampleVideoLinks: nextLinks
      }
    });
  };

  const handleRemoveSampleVideo = (index) => {
    const currentLinks = Array.isArray(formData.teachingExperience.sampleVideoLinks) && formData.teachingExperience.sampleVideoLinks.length > 0
      ? [...formData.teachingExperience.sampleVideoLinks]
      : [''];
    if (currentLinks.length <= 1) return;

    const nextLinks = currentLinks.filter((_, i) => i !== index);
    const firstNonEmpty = nextLinks.map((v) => v.trim()).find(Boolean) || '';
    const updated = {
      ...formData,
      teachingExperience: {
        ...formData.teachingExperience,
        sampleVideoLinks: nextLinks,
        sampleVideoUrl: firstNonEmpty
      }
    };
    setFormData(updated);
    syncSampleVideoErrors(nextLinks, { forceAll: sampleVideoTouched });

    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    saveToServer(updated, activeStep);
  };
  const handlePhotoUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error('Profile photo size must be less than 5MB.');
      return;
    }

    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type.toLowerCase())) {
      toast.error('Please select a valid image file (PNG, JPG, or WEBP).');
      return;
    }

    setAutoSaveStatus('saving');

    const formDataPayload = new FormData();
    formDataPayload.append('file', file);

    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(`${API_BASE_URL}/upload/photo`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formDataPayload
      });
      const data = await response.json();

      if (data.success) {
        setPhotoLoadError(false);
        const updated = {
          ...formData,
          personalInfo: {
            ...formData.personalInfo,
            photoUrl: data.photoUrl
          }
        };
        setFormData(updated);

        localStorage.removeItem('upskillr_user');
        const storedUser = sessionStorage.getItem('upskillr_user');
        if (storedUser) {
          try {
            const u = JSON.parse(storedUser);
            u.avatar = data.photoUrl;
            sessionStorage.setItem('upskillr_user', JSON.stringify(u));
            window.dispatchEvent(new Event('upskillr_user_updated'));
          } catch (err) { }
        }

        setAutoSaveStatus('saved');
        toast.success('Profile photo updated successfully!');
        setTimeout(() => {
          setAutoSaveStatus('idle');
        }, 3000);
      } else {
        toast.error(data.message || 'Failed to upload photo.');
        setAutoSaveStatus('error');
      }
    } catch (err) {
      console.error('Photo upload error:', err);
      toast.error('Network error while uploading photo.');
      setAutoSaveStatus('error');
    } finally {
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  // Remove Photo Handler
  const handleRemovePhoto = async () => {
    setAutoSaveStatus('saving');
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(`${API_BASE_URL}/upload/photo`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();

      if (data.success) {
        setPhotoLoadError(false);
        const updated = {
          ...formData,
          personalInfo: {
            ...formData.personalInfo,
            photoUrl: ''
          }
        };
        setFormData(updated);

        localStorage.removeItem('upskillr_user');
        const storedUser = sessionStorage.getItem('upskillr_user');
        if (storedUser) {
          try {
            const u = JSON.parse(storedUser);
            u.avatar = '';
            sessionStorage.setItem('upskillr_user', JSON.stringify(u));
            window.dispatchEvent(new Event('upskillr_user_updated'));
          } catch (err) { }
        }
        if (photoInputRef.current) photoInputRef.current.value = '';

        setAutoSaveStatus('saved');
        toast.success('Profile photo removed.');
        setTimeout(() => {
          setAutoSaveStatus('idle');
        }, 3000);
      } else {
        toast.error(data.message || 'Failed to remove photo.');
        setAutoSaveStatus('error');
      }
    } catch (err) {
      toast.error('Failed to remove photo.');
      setAutoSaveStatus('error');
    }
  };

  // Resume File Upload Handler
  const handleResumeUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error('Resume file size must be less than 10MB.');
      return;
    }

    const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    if (!['.pdf', '.doc', '.docx'].includes(ext)) {
      toast.error('Please select a valid document format (.pdf, .doc, or .docx).');
      return;
    }

    setAutoSaveStatus('saving');

    const formDataPayload = new FormData();
    formDataPayload.append('file', file);

    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(`${API_BASE_URL}/upload/resume`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formDataPayload
      });
      const data = await response.json();

      if (data.success && data.resume) {
        const updated = {
          ...formData,
          documents: {
            ...formData.documents,
            resume: data.resume
          }
        };
        setFormData(updated);
        setAutoSaveStatus('saved');
        toast.success('Resume document uploaded successfully!');
        setTimeout(() => {
          setAutoSaveStatus('idle');
        }, 3000);
      } else {
        toast.error(data.message || 'Failed to upload resume.');
        setAutoSaveStatus('error');
      }
    } catch (err) {
      console.error('Resume upload error:', err);
      toast.error('Network error while uploading resume.');
      setAutoSaveStatus('error');
    }
  };

  // Remove Resume Handler
  const handleRemoveResume = async () => {
    setAutoSaveStatus('saving');
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(`${API_BASE_URL}/upload/resume`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      const data = await response.json();

      if (data.success) {
        const updated = {
          ...formData,
          documents: {
            ...formData.documents,
            resume: { url: '', originalName: '', size: 0, mimeType: '' }
          }
        };
        setFormData(updated);
        setAutoSaveStatus('saved');
        toast.success('Resume document removed.');
        setTimeout(() => {
          setAutoSaveStatus('idle');
        }, 3000);
      }
    } catch (err) {
      toast.error('Failed to remove resume.');
      setAutoSaveStatus('error');
    }
  };

  // Certificate File Upload Handler for Certification Modal
  const handleCertFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      toast.error('Certificate file size must be less than 10MB.');
      return;
    }

    const ext = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    if (ext !== '.pdf' && file.type !== 'application/pdf') {
      toast.error('Please select a valid PDF certificate file (.pdf format only).');
      return;
    }

    setCertUploading(true);

    const formDataPayload = new FormData();
    formDataPayload.append('file', file);

    try {
      const token = sessionStorage.getItem('upskillr_token');
      const response = await fetch(`${API_BASE_URL}/upload/certificate`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formDataPayload
      });
      const data = await response.json();

      if (data.success && data.certificateFile) {
        setCertForm((prev) => ({
          ...prev,
          certificateFile: data.certificateFile
        }));
      } else {
        toast.error(data.message || 'Failed to upload certificate file.');
      }
    } catch (err) {
      console.error('Certificate file upload error:', err);
      toast.error('Network error while uploading certificate file.');
    } finally {
      setCertUploading(false);
    }
  };

  // Remove Certificate File Handler
  const handleRemoveCertFile = () => {
    const existingUrl = certForm.certificateFile?.url;
    if (existingUrl) {
      const token = sessionStorage.getItem('upskillr_token');
      fetch(`${API_BASE_URL}/upload/certificate`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ url: existingUrl })
      }).catch(err => console.warn('Certificate cleanup notice:', err));
    }
    setCertForm((prev) => ({
      ...prev,
      certificateFile: { url: '', originalName: '', size: 0, mimeType: '' }
    }));
  };

  // Universal In-App Document Preview Handler (Pure Canvas/Image — GUARANTEES NO DEVICE DOWNLOADS)
  const handleViewPdf = (rawUrl, originalName = 'document.pdf') => {
    if (!rawUrl) {
      toast.error('No document file attached.');
      return;
    }

    let url = rawUrl;
    // Clean if URL was erroneously prefixed with backend origin
    if (url.includes('data:application/pdf') || url.includes('data:application/octet-stream') || url.includes('data:image/')) {
      const dataIdx = url.indexOf('data:');
      url = url.substring(dataIdx);
    } else if (!url.startsWith('http') && !url.startsWith('data:') && !url.startsWith('blob:')) {
      url = `${BACKEND_URL}${url.startsWith('/') ? '' : '/'}${url}`;
    }

    const isImage = /\.(jpg|jpeg|png|webp|svg)($|\?)/i.test(originalName || '') ||
                    url.startsWith('data:image/') ||
                    /\.(jpg|jpeg|png|webp|svg)($|\?)/i.test(url);

    if (renderTaskRef.current) {
      try { renderTaskRef.current.cancel(); } catch (e) {}
    }
    pdfDocRef.current = null;
    setPdfPageNum(1);
    setPdfNumPages(1);
    setPdfScale(1.15);
    setPdfError('');
    setPdfPreview({
      isOpen: true,
      url,
      title: originalName || (isImage ? 'Certificate Image' : 'Certificate PDF Document'),
      isPdf: !isImage,
      isImage: isImage
    });
  };

  const handleClosePdfPreview = () => {
    if (renderTaskRef.current) {
      try { renderTaskRef.current.cancel(); } catch (e) {}
      renderTaskRef.current = null;
    }
    if (pdfDocRef.current) {
      try { pdfDocRef.current.destroy(); } catch (e) {}
      pdfDocRef.current = null;
    }
    if (pdfCanvasRef.current) {
      try {
        const ctx = pdfCanvasRef.current.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, pdfCanvasRef.current.width, pdfCanvasRef.current.height);
      } catch (e) {}
    }
    setPdfPreview({ isOpen: false, url: '', title: '', isPdf: false, isImage: false });
    setPdfError('');
    setPdfLoading(false);
  };

  // Safe PDF.js Loader & Canvas Renderer
  const loadPdfDocument = async (url) => {
    setPdfLoading(true);
    setPdfError('');
    try {
      let pdfjs = window.pdfjsLib;
      if (!pdfjs) {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
          s.onload = () => {
            if (window.pdfjsLib) {
              window.pdfjsLib.GlobalWorkerOptions.workerSrc =
                'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
              resolve();
            } else reject(new Error('PDF.js unavailable'));
          };
          s.onerror = () => reject(new Error('Failed to load PDF preview engine'));
          document.head.appendChild(s);
        });
        pdfjs = window.pdfjsLib;
      }

      let rawData;
      if (url.startsWith('data:')) {
        const parts = url.split(';base64,');
        const base64Content = parts[1] || '';
        const binaryString = window.atob(base64Content);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        rawData = bytes;
      } else {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error('Direct fetch failed');
          const buffer = await res.arrayBuffer();
          rawData = new Uint8Array(buffer);
        } catch (fetchErr) {
          // If direct fetch fails (e.g. Cloudinary CORS), proxy via backend
          const token = sessionStorage.getItem('upskillr_token');
          const proxyRes = await fetch(`${API_BASE_URL}/preview-proxy?url=${encodeURIComponent(url)}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {}
          });
          if (!proxyRes.ok) throw new Error('Could not stream document preview');
          const buffer = await proxyRes.arrayBuffer();
          rawData = new Uint8Array(buffer);
        }
      }

      const loadingTask = pdfjs.getDocument({ data: rawData });
      const loadedDoc = await loadingTask.promise;
      rawData = null; // Release binary array immediately to free browser RAM
      pdfDocRef.current = loadedDoc;
      setPdfNumPages(loadedDoc.numPages || 1);
      setPdfPageNum(1);
      setPdfLoading(false);
    } catch (err) {
      console.error('PDF preview error:', err);
      setPdfError('Could not render document preview. Format may be unsupported.');
      setPdfLoading(false);
    }
  };

  const renderCurrentPage = async () => {
    if (!pdfDocRef.current || !pdfCanvasRef.current) return;
    try {
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch (e) {}
      }
      const page = await pdfDocRef.current.getPage(pdfPageNum);
      const viewport = page.getViewport({ scale: pdfScale });
      const canvas = pdfCanvasRef.current;
      if (!canvas) return;
      const context = canvas.getContext('2d');
      canvas.height = viewport.height;
      canvas.width = viewport.width;

      const renderContext = {
        canvasContext: context,
        viewport: viewport
      };
      const renderTask = page.render(renderContext);
      renderTaskRef.current = renderTask;
      await renderTask.promise;
    } catch (err) {
      if (err.name !== 'RenderingCancelledException') {
        console.error('Page render error:', err);
      }
    }
  };

  useEffect(() => {
    if (pdfPreview.isOpen && pdfPreview.isPdf && pdfPreview.url) {
      loadPdfDocument(pdfPreview.url);
    }
  }, [pdfPreview.isOpen, pdfPreview.url, pdfPreview.isPdf]);

  useEffect(() => {
    if (pdfDocRef.current && pdfPreview.isOpen && pdfPreview.isPdf && !pdfLoading) {
      renderCurrentPage();
    }
  }, [pdfPageNum, pdfScale, pdfLoading, pdfPreview.isOpen, pdfPreview.isPdf]);

  // Cleanup all in-memory preview buffers when component unmounts
  useEffect(() => {
    return () => {
      if (renderTaskRef.current) {
        try { renderTaskRef.current.cancel(); } catch (e) {}
        renderTaskRef.current = null;
      }
      if (pdfDocRef.current) {
        try { pdfDocRef.current.destroy(); } catch (e) {}
        pdfDocRef.current = null;
      }
    };
  }, []);

  // Skill Tag Handlers
  const handleAddSkill = (skillText) => {
    const trimmed = skillText.trim();
    if (!trimmed) return;
    const currentSkills = formData.professionalInfo.keySkills || [];
    if (currentSkills.includes(trimmed)) {
      setSkillInputValue('');
      return;
    }
    const updatedSkills = [...currentSkills, trimmed];
    const updated = {
      ...formData,
      professionalInfo: {
        ...formData.professionalInfo,
        keySkills: updatedSkills
      }
    };
    setFormData(updated);
    setSkillInputValue('');
    saveToServer(updated, activeStep);
  };

  const handleRemoveSkill = (indexToRemove) => {
    const currentSkills = formData.professionalInfo.keySkills || [];
    const updatedSkills = currentSkills.filter((_, idx) => idx !== indexToRemove);
    const updated = {
      ...formData,
      professionalInfo: {
        ...formData.professionalInfo,
        keySkills: updatedSkills
      }
    };
    setFormData(updated);
    saveToServer(updated, activeStep);
  };

  const handleSkillKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      handleAddSkill(skillInputValue);
    } else if (e.key === 'Backspace' && !skillInputValue) {
      const currentSkills = formData.professionalInfo.keySkills || [];
      if (currentSkills.length > 0) {
        handleRemoveSkill(currentSkills.length - 1);
      }
    }
  };

  // Certification Modal Management
  const handleOpenCertModal = (indexToEdit = null) => {
    setCertModalError('');
    if (indexToEdit !== null) {
      const existing = formData.coursesExpertise.certifications[indexToEdit];
      setEditingCertIndex(indexToEdit);
      setCertForm({
        name: existing.name || '',
        issuingOrganization: existing.issuingOrganization || '',
        issueDate: existing.issueDate || '',
        expirationDate: existing.expirationDate || '',
        doesNotExpire: existing.doesNotExpire || false,
        credentialId: existing.credentialId || '',
        credentialUrl: existing.credentialUrl || '',
        certificateFile: existing.certificateFile || { url: '', originalName: '', size: 0, mimeType: '' }
      });
    } else {
      setEditingCertIndex(null);
      setCertForm({
        name: '',
        issuingOrganization: '',
        issueDate: '',
        expirationDate: '',
        doesNotExpire: false,
        credentialId: '',
        credentialUrl: '',
        certificateFile: { url: '', originalName: '', size: 0, mimeType: '' }
      });
    }
    setShowCertModal(true);
  };

  const handleSaveCert = () => {
    if (!certForm.name.trim() || !certForm.issuingOrganization.trim()) {
      setCertModalError('Certification Name and Issuing Organization are required.');
      toast.error('Please fill in all required certificate details.');
      return;
    }

    if (!certForm.certificateFile?.url) {
      setCertModalError('Please upload the certificate PDF document before saving.');
      toast.error('Please upload the certificate PDF document.');
      return;
    }

    setCertModalError('');

    const currentCerts = [...(formData.coursesExpertise.certifications || [])];
    if (editingCertIndex !== null) {
      currentCerts[editingCertIndex] = certForm;
    } else {
      currentCerts.push(certForm);
    }

    const updated = {
      ...formData,
      coursesExpertise: {
        ...formData.coursesExpertise,
        certifications: currentCerts
      }
    };
    setFormData(updated);
    setShowCertModal(false);
    saveToServer(updated, activeStep);
  };

  const handleRemoveCert = (indexToRemove) => {
    const currentCerts = (formData.coursesExpertise.certifications || []).filter(
      (_, idx) => idx !== indexToRemove
    );
    const updated = {
      ...formData,
      coursesExpertise: {
        ...formData.coursesExpertise,
        certifications: currentCerts
      }
    };
    setFormData(updated);
    saveToServer(updated, activeStep);
  };

  // Step Navigation Handlers
  const handleSaveAndContinue = () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (activeStep === 4) {
      setSampleVideoTouched(true);
      const currentLinks = Array.isArray(formData.teachingExperience.sampleVideoLinks) && formData.teachingExperience.sampleVideoLinks.length > 0
        ? formData.teachingExperience.sampleVideoLinks
        : [''];
      const validation = validateSampleVideoLinksClient(currentLinks);

      if (!validation.ok) {
        setSampleVideoErrors(validation.rowErrors);
        const focusIdx = validation.firstInvalidIndex >= 0 ? validation.firstInvalidIndex : 0;
        const targetInput = sampleVideoInputRefs.current[focusIdx];
        if (targetInput) {
          targetInput.focus();
          if (typeof targetInput.scrollIntoView === 'function') {
            targetInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        }
        toast.error(validation.summaryErrors[0] || 'Please fix the sample video links before continuing.');
        return;
      }

      // Trim whitespace and drop completely empty extra rows on save
      const cleanedLinks = validation.validLinks;
      const cleanedData = {
        ...formData,
        teachingExperience: {
          ...formData.teachingExperience,
          sampleVideoLinks: cleanedLinks,
          sampleVideoUrl: cleanedLinks[0] || ''
        }
      };
      setFormData(cleanedData);
      setSampleVideoErrors({});

      const next = Math.min(activeStep + 1, 7);
      setActiveStep(next);
      saveToServer(cleanedData, next);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const next = Math.min(activeStep + 1, 7);
    setActiveStep(next);
    saveToServer(formData, next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveAndExitConfirm = async () => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    await saveToServer(formData, activeStep);
    onLogout();
  };

  const handleBack = () => {
    const prev = Math.max(activeStep - 1, 1);
    setActiveStep(prev);
    saveToServer(formData, prev);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Submit Application Handler
  const handleSubmitApplication = async () => {
    const sectionErrors = getSectionValidationErrors(formData);
    const hasSectionErrors = Object.values(sectionErrors).some(Boolean);

    const currentLinks = Array.isArray(formData.teachingExperience.sampleVideoLinks) && formData.teachingExperience.sampleVideoLinks.length > 0
      ? formData.teachingExperience.sampleVideoLinks
      : resolveSampleVideoLinks(formData.teachingExperience);
    const linkCheck = validateSampleVideoLinksClient(currentLinks);

    if (!linkCheck.ok) {
      setSampleVideoTouched(true);
      setSampleVideoErrors(linkCheck.rowErrors);
      setActiveStep(4);
      setTimeout(() => {
        const focusIdx = linkCheck.firstInvalidIndex >= 0 ? linkCheck.firstInvalidIndex : 0;
        sampleVideoInputRefs.current[focusIdx]?.focus();
      }, 60);
      toast.error(linkCheck.summaryErrors[0] || 'Please add at least 1 valid sample video link before submitting.');
      return;
    }

    if (hasSectionErrors) {
      toast.error('Please complete all missing required fields before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const token = sessionStorage.getItem('upskillr_token');
      const cleanedLinks = linkCheck.validLinks;
      const finalFormData = {
        ...formData,
        teachingExperience: {
          ...formData.teachingExperience,
          sampleVideoLinks: cleanedLinks,
          sampleVideoUrl: cleanedLinks[0] || ''
        }
      };

      // Save final data state first
      const putRes = await fetch(API_BASE_URL, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ ...finalFormData, currentSection: 7 })
      });
      const putData = await putRes.json();
      if (!putRes.ok || !putData.success) {
        toast.error(putData.message || 'Failed to save application before submitting.');
        setSubmitting(false);
        return;
      }

      // Submit application
      const response = await fetch(`${API_BASE_URL}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }
      });

      const data = await response.json();
      if (data.success) {
        // Destroy and purge all temporary document preview memory buffers
        handleClosePdfPreview();

        if (data.user) {
          localStorage.removeItem('upskillr_user');
          sessionStorage.setItem('upskillr_user', JSON.stringify(data.user));
          window.dispatchEvent(new Event('upskillr_user_updated'));
        }
        setAppStatus(data.applicationStatus || 'pending');
        toast.success(
          data.isResubmission
            ? 'Updated application resubmitted for administrative review!'
            : 'Application submitted successfully! It is now awaiting administrative review.'
        );
      } else {
        toast.error(data.message || 'Failed to submit application.');
      }
    } catch (err) {
      console.error('Submission error:', err);
      toast.error('Network error while submitting application.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="app-loading-screen">
        <RefreshCw className="spinner-icon" size={36} />
        <span>Loading your application progress...</span>
      </div>
    );
  }

  // Paused Approved Instructor Gate
  if (accountStatus === 'paused') {
    return (
      <div className="instructor-application-page">
        <header className="app-header-nav">
          <div className="app-header-container">
            <a href="/" className="app-brand" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
              <div className="app-brand-icon-box"><BookOpen size={22} /></div>
              <span className="app-brand-title">UpSkillr Studio</span>
            </a>
            <button type="button" className="btn-save-exit" onClick={() => setShowLogoutModal(true)}>
              <LogOut size={16} />
              <span>Log Out</span>
            </button>
          </div>
        </header>
        <main className="app-status-screen-wrap">
          <div className="app-status-card paused">
            <div className="app-status-icon-circle paused">
              <AlertCircle size={32} />
            </div>
            <h1>Instructor Account Temporarily Paused</h1>
            <p className="app-status-desc">
              Your instructor account has temporarily been paused by the administrator. Please contact the admin for further assistance.
            </p>
            <div className="app-status-actions">
              <button type="button" className="btn-secondary-prev" onClick={() => navigate('/')}>
                Back to Home
              </button>
              <button type="button" className="btn-primary-next" onClick={() => setShowLogoutModal(true)}>
                <LogOut size={16} />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        </main>
        <LogoutModal isOpen={showLogoutModal} onClose={() => setShowLogoutModal(false)} onConfirm={onLogout} />
      </div>
    );
  }

  // Pending / Submitted Application Waiting Screen
  if (appStatus === 'pending' || appStatus === 'submitted') {
    return (
      <div className="instructor-application-page">
        <header className="app-header-nav">
          <div className="app-header-container">
            <a href="/" className="app-brand" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
              <div className="app-brand-icon-box"><BookOpen size={22} /></div>
              <span className="app-brand-title">UpSkillr Studio</span>
            </a>
            <div className="app-header-right">
              <button type="button" className="btn-save-exit" onClick={fetchApplicationData}>
                <RefreshCw size={15} />
                <span>Refresh Status</span>
              </button>
              <button type="button" className="btn-save-exit" onClick={() => setShowLogoutModal(true)}>
                <LogOut size={16} />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        </header>
        <main className="app-status-screen-wrap">
          <div className="app-status-card pending">
            <div className="app-status-icon-circle pending">
              <CheckCircle2 size={32} />
            </div>
            <span className="app-status-pill pending">Pending Admin Review</span>
            <h1>Your Instructor Application Is Under Review</h1>
            <p className="app-status-desc">
              Thank you for completing your UpSkillR Instructor Application. Our administration team is currently reviewing your credentials and documents. You will receive an email notification once a decision has been made.
            </p>
            {adminFeedback.submittedAt && (
              <p className="app-status-meta">
                Submitted on {new Date(adminFeedback.submittedAt).toLocaleString()}
              </p>
            )}
            <div className="app-status-actions">
              <button type="button" className="btn-secondary-prev" onClick={() => navigate('/')}>
                Back to Home
              </button>
              <button type="button" className="btn-primary-next" onClick={fetchApplicationData}>
                <RefreshCw size={16} />
                <span>Check Approval Status</span>
              </button>
            </div>
          </div>
        </main>
        <LogoutModal isOpen={showLogoutModal} onClose={() => setShowLogoutModal(false)} onConfirm={onLogout} />
      </div>
    );
  }

  // Rejected Application Status Screen
  if (appStatus === 'rejected') {
    return (
      <div className="instructor-application-page">
        <header className="app-header-nav">
          <div className="app-header-container">
            <a href="/" className="app-brand" onClick={(e) => { e.preventDefault(); navigate('/'); }}>
              <div className="app-brand-icon-box"><BookOpen size={22} /></div>
              <span className="app-brand-title">UpSkillr Studio</span>
            </a>
            <button type="button" className="btn-save-exit" onClick={() => setShowLogoutModal(true)}>
              <LogOut size={16} />
              <span>Log Out</span>
            </button>
          </div>
        </header>
        <main className="app-status-screen-wrap">
          <div className="app-status-card rejected">
            <div className="app-status-icon-circle rejected">
              <AlertCircle size={32} />
            </div>
            <span className="app-status-pill rejected">Application Rejected</span>
            <h1>Update on Your Instructor Application</h1>
            <p className="app-status-desc">
              Unfortunately, your instructor application was not approved at this time.
            </p>
            {adminFeedback.rejectionReason && (
              <div className="app-status-reason-box">
                <strong>Admin Feedback:</strong>
                <p>{adminFeedback.rejectionReason}</p>
              </div>
            )}
            <div className="app-status-actions">
              <button type="button" className="btn-secondary-prev" onClick={() => navigate('/')}>
                Back to Home
              </button>
              <button type="button" className="btn-primary-next" onClick={() => setShowLogoutModal(true)}>
                <LogOut size={16} />
                <span>Log Out</span>
              </button>
            </div>
          </div>
        </main>
        <LogoutModal isOpen={showLogoutModal} onClose={() => setShowLogoutModal(false)} onConfirm={onLogout} />
      </div>
    );
  }

  const steps = [
    { id: 1, name: 'Personal Info', icon: User },
    { id: 2, name: 'Professional Info', icon: Briefcase },
    { id: 3, name: 'Education', icon: GraduationCap },
    { id: 4, name: 'Teaching Experience', icon: Video },
    { id: 5, name: 'Courses & Expertise', icon: Award },
    { id: 6, name: 'Documents', icon: FileText },
    { id: 7, name: 'Review & Submit', icon: CheckCircle2 }
  ];

  const getFullAssetUrl = (url) => {
    if (!url) return '';
    if (
      url.startsWith('data:') ||
      url.startsWith('blob:') ||
      url.startsWith('http://') ||
      url.startsWith('https://')
    ) {
      return url;
    }
    const cleanPath = url.startsWith('/') ? url : `/${url}`;
    return `${BACKEND_URL}${cleanPath}`;
  };

  const photoFullUrl = getFullAssetUrl(formData.personalInfo.photoUrl);

  const currentSelectedCountry = findCountryByNameOrCode(
    formData.personalInfo.country,
    formData.personalInfo.countryCode
  );

  const sectionMissingDetails = getSectionMissingDetails(formData);
  const sectionErrors = getSectionValidationErrors(formData);
  const hasReviewErrors = Object.values(sectionErrors).some(Boolean);

  // Compute filtered skill suggestions for the Key Technical Skills dropdown
  const currentSelectedSkills = formData.professionalInfo.keySkills || [];
  const filteredSkillSuggestions = POPULAR_SKILLS.filter(
    (skill) =>
      !currentSelectedSkills.includes(skill) &&
      (!skillInputValue || skill.toLowerCase().includes(skillInputValue.toLowerCase()))
  );

  return (
    <div className="instructor-application-page">
      {/* Top Application Header Navigation */}
      <header className="app-header-nav">
        <div className="app-header-container">
          <a
            href="/"
            className="app-brand"
            onClick={(e) => {
              e.preventDefault();
              navigate('/');
            }}
          >
            <div className="app-brand-icon-box">
              <BookOpen size={22} />
            </div>
            <span className="app-brand-title">UpSkillr Studio</span>
          </a>

          <div className="app-header-right">
            {/* Live Auto-Save Status Badge */}
            <div className={`autosave-status-badge ${autoSaveStatus}`}>
              {autoSaveStatus === 'saving' && (
                <>
                  <RefreshCw size={14} className="spinner-icon" />
                  <span>Saving...</span>
                </>
              )}
              {autoSaveStatus === 'saved' && (
                <>
                  <Check size={14} />
                  <span>Saved just now</span>
                </>
              )}
              {autoSaveStatus === 'error' && (
                <>
                  <AlertCircle size={14} />
                  <span>Unable to save</span>
                </>
              )}
              {autoSaveStatus === 'idle' && (
                <>
                  <Save size={14} />
                  <span>Auto-save enabled</span>
                </>
              )}
            </div>

            <button type="button" className="btn-save-exit" onClick={() => setShowLogoutModal(true)}>
              <LogOut size={16} />
              <span>Save & Exit</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container Layout */}
      <main className="app-main-layout">
        {/* Left Column: Stepper Sidebar Timeline */}
        <aside className="app-stepper-sidebar">
          <div className="stepper-header">
            <h2 className="stepper-title">Instructor Application</h2>
            <p className="stepper-subtitle">Complete all steps to unlock Dashboard access</p>

            <div className="stepper-progress-bar-bg">
              <div
                className="stepper-progress-bar-fill"
                style={{ width: `${Math.round((activeStep / 7) * 100)}%` }}
              />
            </div>
          </div>

          <ul className="stepper-list">
            {steps.map((step) => {
              const StepIcon = step.icon;
              const isCompleted = activeStep > step.id;
              const isActive = activeStep === step.id;

              return (
                <li
                  key={step.id}
                  className={`stepper-item ${isActive ? 'active' : ''} ${isCompleted ? 'completed' : ''}`}
                  onClick={() => setActiveStep(step.id)}
                >
                  <div className="stepper-icon-box">
                    {isCompleted ? <Check size={16} strokeWidth={3} /> : <StepIcon size={16} />}
                  </div>
                  <div className="stepper-info">
                    <span className="stepper-step-label">Step {step.id}</span>
                    <span className="stepper-step-name">{step.name}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Right Column: Active Form Workspace Section */}
        <section className="app-form-workspace">
          {appStatus === 'changes_requested' && (
            <div className="app-changes-requested-banner" role="alert">
              <div className="app-changes-banner-title">
                <AlertCircle size={18} />
                <span>Action Required — Changes Requested by Administrator</span>
              </div>
              {adminFeedback.changesRequestedReason && (
                <p className="app-changes-banner-body">{adminFeedback.changesRequestedReason}</p>
              )}
              <p className="app-changes-banner-hint">
                Update the relevant sections below and click <strong>Resubmit Application</strong> in Step 7 when ready.
              </p>
            </div>
          )}
          {/* STEP 1: Personal Information */}
          {activeStep === 1 && (
            <div className="form-section-content">
              <div className="form-section-header">
                <span className="section-badge">Section 1 of 7</span>
                <h1 className="section-title">Personal Information</h1>
                <p className="section-subtitle">Introduce yourself and setup your professional instructor profile.</p>
              </div>

              {/* Profile Photo Uploader Card with Default Profile Icon */}
              <div className="photo-uploader-card">
                <div className="profile-avatar-wrapper">
                  {photoFullUrl && !photoLoadError ? (
                    <img
                      src={photoFullUrl}
                      alt="Instructor Profile"
                      className="profile-avatar-img"
                      onError={() => setPhotoLoadError(true)}
                    />
                  ) : (
                    <User size={40} />
                  )}
                </div>

                <div className="photo-uploader-info">
                  <span className="photo-title">Profile Photo <span style={{ fontSize: '0.82rem', fontWeight: 500, color: 'var(--text-muted)' }}>(Optional)</span></span>
                  <span className="photo-desc">
                    {photoFullUrl
                      ? 'Custom profile photo uploaded. You can replace or remove it.'
                      : 'No photo uploaded. Default professional profile icon is shown.'}
                  </span>

                  <div className="photo-actions-row">
                    <input
                      type="file"
                      ref={photoInputRef}
                      accept="image/png,image/jpeg,image/webp"
                      style={{ display: 'none' }}
                      onChange={handlePhotoUpload}
                    />

                    <button
                      type="button"
                      className="btn-upload-action"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Upload size={15} />
                      <span>{photoFullUrl ? 'Replace Photo' : 'Upload Photo'}</span>
                    </button>

                    {photoFullUrl && (
                      <button
                        type="button"
                        className="btn-remove-action"
                        onClick={handleRemovePhoto}
                      >
                        <Trash2 size={15} />
                        <span>Remove Photo</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="form-grid-2col">
                <div className="form-group-field">
                  <label className="field-label">Full Name <span className="required-star">*</span></label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. Dr. Alex Morgan"
                    value={formData.personalInfo.fullName}
                    onChange={(e) => handleInputChange('personalInfo', 'fullName', e.target.value)}
                    required
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">Email Address <span className="required-star">*</span></label>
                  <input
                    type="email"
                    className="field-input read-only-input"
                    value={formData.personalInfo.email}
                    disabled
                    readOnly
                    title="Email address is linked to your account and cannot be modified."
                  />
                  <span className="field-hint" style={{ fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)', marginTop: '4px', display: 'block' }}>
                    Email is linked to your account and cannot be modified.
                  </span>
                </div>
              </div>

              {/* Country & Phone Number Fields */}
              <div className="form-grid-2col" style={{ marginTop: '1rem' }}>
                <div className="form-group-field">
                  <label className="field-label">Country <span className="required-star">*</span></label>
                  <SearchableSelect
                    value={formData.personalInfo.country}
                    onChange={(val, opt) => handleCountrySelect(val, opt)}
                    options={ALL_COUNTRIES}
                    placeholder="Search country..."
                    allowCustom={false}
                    getOptionValue={(c) => c.name}
                    getOptionLabel={(c) => c.name}
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">Phone Number <span className="required-star">*</span></label>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <div
                      style={{
                        padding: '10px 14px',
                        backgroundColor: 'var(--background)',
                        border: '1px solid var(--border)',
                        borderRadius: 'var(--radius-md, 8px)',
                        fontWeight: 700,
                        color: 'var(--text-primary)',
                        minWidth: '70px',
                        textAlign: 'center',
                        fontSize: '0.95rem'
                      }}
                    >
                      {formData.personalInfo.countryCode || '+91'}
                    </div>
                    <input
                      type="tel"
                      className="field-input"
                      placeholder={`e.g. ${'9'.repeat(currentSelectedCountry.maxLength)}`}
                      value={formData.personalInfo.phone}
                      onChange={handlePhoneInputChange}
                      maxLength={currentSelectedCountry.maxLength}
                      required
                    />
                  </div>
                  {formData.personalInfo.phone &&
                    formData.personalInfo.phone.replace(/\D/g, '').length !== currentSelectedCountry.maxLength && (
                      <span className="field-hint" style={{ color: 'var(--color-error)', marginTop: '4px' }}>
                        {currentSelectedCountry.name} phone numbers must contain {currentSelectedCountry.maxLength} digits.
                      </span>
                    )}
                </div>
              </div>

              {/* Professional Title Searchable Select + Specify Other / Custom */}
              <div className="form-group-field" style={{ marginTop: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                  <label className="field-label" style={{ margin: 0 }}>
                    Professional Title <span className="required-star">*</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const isCurrentlyOther =
                        formData.personalInfo.professionalTitle === 'Other' ||
                        formData.personalInfo.professionalTitle === 'Other (Specify Custom Title)' ||
                        formData.personalInfo.professionalTitle?.toLowerCase().startsWith('other');
                      const nextVal = isCurrentlyOther ? '' : 'Other (Specify Custom Title)';
                      const updatedPersonalInfo = {
                        ...formData.personalInfo,
                        professionalTitle: nextVal,
                        professionalTitleOther: isCurrentlyOther ? '' : formData.personalInfo.professionalTitleOther
                      };
                      const updated = { ...formData, personalInfo: updatedPersonalInfo };
                      setFormData(updated);
                      saveToServer(updated, activeStep);
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: '0.82rem',
                      color: 'var(--brand-primary, #10b981)',
                      cursor: 'pointer',
                      fontWeight: 600,
                      textDecoration: 'underline'
                    }}
                  >
                    {formData.personalInfo.professionalTitle === 'Other' ||
                      formData.personalInfo.professionalTitle === 'Other (Specify Custom Title)' ||
                      formData.personalInfo.professionalTitle?.toLowerCase().startsWith('other')
                      ? 'Choose from predefined list'
                      : 'or enter custom title'}
                  </button>
                </div>
                <SearchableSelect
                  value={formData.personalInfo.professionalTitle}
                  onChange={(val) => {
                    const isOther =
                      val === 'Other' ||
                      val === 'Other (Specify Custom Title)' ||
                      val.toLowerCase().startsWith('other');
                    const updatedPersonalInfo = {
                      ...formData.personalInfo,
                      professionalTitle: val,
                      professionalTitleOther: isOther ? formData.personalInfo.professionalTitleOther : ''
                    };
                    const updated = { ...formData, personalInfo: updatedPersonalInfo };
                    setFormData(updated);
                    saveToServer(updated, activeStep);
                  }}
                  options={PROFESSIONAL_TITLE_OPTIONS}
                  placeholder="Select Professional Title..."
                  allowCustom={true}
                />
              </div>

              {(formData.personalInfo.professionalTitle === 'Other' ||
                formData.personalInfo.professionalTitle === 'Other (Specify Custom Title)' ||
                formData.personalInfo.professionalTitle?.toLowerCase().startsWith('other')) && (
                  <div className="form-group-field" style={{ marginTop: '0.75rem' }}>
                    <label className="field-label">Custom Professional Title <span className="required-star">*</span></label>
                    <input
                      type="text"
                      className="field-input"
                      placeholder="e.g. Lead AI Systems Architect"
                      value={formData.personalInfo.professionalTitleOther}
                      onChange={(e) => handleInputChange('personalInfo', 'professionalTitleOther', e.target.value)}
                      required
                    />
                  </div>
                )}

              <div className="form-group-field" style={{ marginTop: '1rem' }}>
                <label className="field-label">Short Instructor Bio <span className="required-star">*</span></label>
                <textarea
                  className="field-textarea"
                  placeholder="Write a brief intro highlighting your background, expertise, and teaching philosophy..."
                  value={formData.personalInfo.bio}
                  onChange={(e) => handleInputChange('personalInfo', 'bio', e.target.value)}
                />
              </div>
            </div>
          )}

          {/* STEP 2: Professional Information */}
          {activeStep === 2 && (
            <div className="form-section-content">
              <div className="form-section-header">
                <span className="section-badge">Section 2 of 7</span>
                <h1 className="section-title">Professional Information</h1>
                <p className="section-subtitle">Share your current industry experience, achievements, and technical background.</p>
              </div>

              <div className="form-grid-2col">
                <div className="form-group-field">
                  <label className="field-label">Current Role / Position <span className="required-star">*</span></label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. Staff Engineer, University Professor"
                    value={formData.professionalInfo.currentRole}
                    onChange={(e) => handleInputChange('professionalInfo', 'currentRole', e.target.value)}
                    required
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">Company / Institution</label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. Google, MIT, Freelance"
                    value={formData.professionalInfo.organization}
                    onChange={(e) => handleInputChange('professionalInfo', 'organization', e.target.value)}
                  />
                </div>
              </div>

              <div className="form-grid-2col">
                <div className="form-group-field">
                  <label className="field-label">Years of Industry Experience <span className="required-star">*</span></label>
                  <SearchableSelect
                    value={formData.professionalInfo.yearsOfExperience}
                    onChange={(val) => handleInputChange('professionalInfo', 'yearsOfExperience', val)}
                    options={YEARS_EXPERIENCE_OPTIONS}
                    placeholder="Select experience..."
                    allowCustom={false}
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">LinkedIn Profile URL</label>
                  <input
                    type="url"
                    className="field-input"
                    placeholder="https://linkedin.com/in/username"
                    value={formData.professionalInfo.linkedinUrl}
                    onChange={(e) => handleInputChange('professionalInfo', 'linkedinUrl', e.target.value)}
                  />
                </div>
              </div>

              <div className="form-group-field">
                <label className="field-label">Website / Portfolio URL</label>
                <input
                  type="url"
                  className="field-input"
                  placeholder="https://yourportfolio.com"
                  value={formData.professionalInfo.websiteUrl}
                  onChange={(e) => handleInputChange('professionalInfo', 'websiteUrl', e.target.value)}
                />
              </div>

              {/* Key Technical Skills & Expertise Tag Input with Autocomplete Suggestions Dropdown */}
              <div className="form-group-field" style={{ position: 'relative' }}>
                <label className="field-label">Key Technical Skills & Expertise <span className="required-star">*</span></label>
                <div className="skills-tag-container">
                  {(formData.professionalInfo.keySkills || []).map((skill, idx) => (
                    <span key={idx} className="skill-tag-chip">
                      <span>{skill}</span>
                      <button
                        type="button"
                        className="skill-tag-remove-btn"
                        onClick={() => handleRemoveSkill(idx)}
                        title="Remove skill"
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}

                  <input
                    type="text"
                    className="skills-tag-input"
                    placeholder={
                      (formData.professionalInfo.keySkills || []).length === 0
                        ? 'Type a skill (e.g. React) and press Enter...'
                        : 'Type a skill...'
                    }
                    value={skillInputValue}
                    onChange={(e) => {
                      setSkillInputValue(e.target.value);
                      setIsSkillDropdownOpen(true);
                    }}
                    onFocus={() => setIsSkillDropdownOpen(true)}
                    onKeyDown={handleSkillKeyDown}
                    onBlur={() => {
                      setTimeout(() => setIsSkillDropdownOpen(false), 200);
                      if (skillInputValue.trim()) {
                        handleAddSkill(skillInputValue);
                      }
                    }}
                  />
                </div>

                {isSkillDropdownOpen && filteredSkillSuggestions.length > 0 && (
                  <div className="skills-dropdown-menu">
                    {filteredSkillSuggestions.map((skill, i) => (
                      <div
                        key={i}
                        className="skills-dropdown-item"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          handleAddSkill(skill);
                          setIsSkillDropdownOpen(false);
                        }}
                      >
                        <span>{skill}</span>
                      </div>
                    ))}
                  </div>
                )}

                <span className="field-hint">
                  Press Enter or comma to create a skill tag, or select from suggestions dropdown.
                </span>
              </div>
            </div>
          )}

          {/* STEP 3: Education */}
          {activeStep === 3 && (
            <div className="form-section-content">
              <div className="form-section-header">
                <span className="section-badge">Section 3 of 7</span>
                <h1 className="section-title">Education & Qualifications</h1>
                <p className="section-subtitle">Provide details regarding your academic qualifications.</p>
              </div>

              <div className="form-grid-2col">
                <div className="form-group-field">
                  <label className="field-label">Highest Degree <span className="required-star">*</span></label>
                  <SearchableSelect
                    value={formData.education.degree}
                    onChange={(val) => {
                      const updatedEdu = {
                        ...formData.education,
                        degree: val,
                        degreeOther: val === 'Other' ? formData.education.degreeOther : ''
                      };
                      const updated = { ...formData, education: updatedEdu };
                      setFormData(updated);
                      saveToServer(updated, activeStep);
                    }}
                    options={HIGHEST_DEGREE_OPTIONS}
                    placeholder="Select degree..."
                    allowCustom={false}
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">Field of Study</label>
                  <SearchableSelect
                    value={formData.education.fieldOfStudy}
                    onChange={(val) => {
                      const updatedEdu = {
                        ...formData.education,
                        fieldOfStudy: val,
                        fieldOfStudyOther: val === 'Other' ? formData.education.fieldOfStudyOther : ''
                      };
                      const updated = { ...formData, education: updatedEdu };
                      setFormData(updated);
                      saveToServer(updated, activeStep);
                    }}
                    options={FIELD_OF_STUDY_OPTIONS}
                    placeholder="Select field of study..."
                    allowCustom={false}
                  />
                </div>
              </div>

              {formData.education.degree === 'Other' && (
                <div className="form-group-field" style={{ marginTop: '0.75rem' }}>
                  <label className="field-label">Please specify your degree:</label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. Master of Computer Applications"
                    value={formData.education.degreeOther}
                    onChange={(e) => handleInputChange('education', 'degreeOther', e.target.value)}
                  />
                </div>
              )}

              {formData.education.fieldOfStudy === 'Other' && (
                <div className="form-group-field" style={{ marginTop: '0.75rem' }}>
                  <label className="field-label">Please specify your field of study:</label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. Quantum Computing"
                    value={formData.education.fieldOfStudyOther}
                    onChange={(e) => handleInputChange('education', 'fieldOfStudyOther', e.target.value)}
                  />
                </div>
              )}

              <div className="form-grid-2col" style={{ marginTop: '1rem' }}>
                <div className="form-group-field">
                  <label className="field-label">University / Institution <span className="required-star">*</span></label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. Stanford University, IIT Delhi"
                    value={formData.education.institution}
                    onChange={(e) => handleInputChange('education', 'institution', e.target.value)}
                    required
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">Graduation Year</label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. 2020"
                    value={formData.education.graduationYear}
                    onChange={(e) => handleInputChange('education', 'graduationYear', e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* STEP 4: Teaching Experience */}
          {activeStep === 4 && (
            <div className="form-section-content">
              <div className="form-section-header">
                <span className="section-badge">Section 4 of 7</span>
                <h1 className="section-title">Teaching Experience</h1>
                <p className="section-subtitle">Tell us about your previous teaching, mentoring, or public speaking experience.</p>
              </div>

              <div className="form-grid-2col">
                <div className="form-group-field">
                  <label className="field-label">Prior Teaching Experience <span className="required-star">*</span></label>
                  <SearchableSelect
                    value={formData.teachingExperience.priorExperience}
                    onChange={(val) => handleInputChange('teachingExperience', 'priorExperience', val)}
                    options={PRIOR_EXPERIENCE_OPTIONS}
                    placeholder="Select prior experience..."
                    allowCustom={false}
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">Target Student Level</label>
                  <SearchableSelect
                    value={formData.teachingExperience.targetStudentLevel}
                    onChange={(val) => handleInputChange('teachingExperience', 'targetStudentLevel', val)}
                    options={TARGET_LEVEL_OPTIONS}
                    placeholder="Select target level..."
                    allowCustom={false}
                  />
                </div>
              </div>

              {/* SINGLE Primary Teaching Style Checkbox Group */}
              <div className="form-group-field" style={{ marginTop: '1.5rem' }}>
                <label className="field-label">Primary Teaching Style <span className="required-star">*</span> (Select all that apply)</label>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                    gap: '10px',
                    marginTop: '8px'
                  }}
                >
                  {TEACHING_STYLE_OPTIONS.map((style, idx) => {
                    const isChecked = (formData.teachingExperience.primaryTeachingStyles || []).includes(style);
                    return (
                      <label
                        key={idx}
                        className="checkbox-label-row"
                        style={{
                          padding: '10px 12px',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius-md, 8px)',
                          backgroundColor: isChecked ? 'var(--brand-soft, rgba(16, 185, 129, 0.15))' : 'var(--background)',
                          cursor: 'pointer'
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => handlePrimaryStyleToggle(style)}
                        />
                        <span style={{ fontWeight: isChecked ? 600 : 400, color: 'var(--text-primary)' }}>{style}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {(formData.teachingExperience.primaryTeachingStyles || []).includes('Other') && (
                <div className="form-group-field" style={{ marginTop: '0.75rem' }}>
                  <label className="field-label">Please describe your primary teaching style:</label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="Describe your custom primary teaching style..."
                    value={formData.teachingExperience.primaryTeachingStyleOther}
                    onChange={(e) => handleInputChange('teachingExperience', 'primaryTeachingStyleOther', e.target.value)}
                  />
                </div>
              )}

              {(() => {
                const sampleLinks =
                  Array.isArray(formData.teachingExperience.sampleVideoLinks) &&
                  formData.teachingExperience.sampleVideoLinks.length > 0
                    ? formData.teachingExperience.sampleVideoLinks
                    : [''];
                const atMaxLimit = sampleLinks.length >= MAX_SAMPLE_VIDEO_LINKS;

                return (
                  <div className="form-group-field sample-video-section">
                    <div className="sample-video-header">
                      <label className="field-label" htmlFor="sample-video-input-0">
                        Sample Video / Demo Teaching Links (YouTube/Vimeo/Drive) <span className="required-star">*</span>
                      </label>
                      <span className="sample-video-counter" aria-live="polite">
                        {sampleLinks.length} / {MAX_SAMPLE_VIDEO_LINKS}
                      </span>
                    </div>

                    <div className="sample-video-list">
                      {sampleLinks.map((linkValue, idx) => {
                        const rowError = sampleVideoErrors[idx] || '';
                        const canRemove = sampleLinks.length > 1;
                        return (
                          <div key={idx} className="sample-video-item">
                            <div className="sample-video-row">
                              <input
                                ref={(el) => {
                                  sampleVideoInputRefs.current[idx] = el;
                                }}
                                id={`sample-video-input-${idx}`}
                                type="url"
                                className={`field-input sample-video-input${rowError ? ' sample-video-input-invalid' : ''}`}
                                placeholder={
                                  idx === 0
                                    ? 'https://youtube.com/watch?v=example'
                                    : 'https://vimeo.com/123456789 or Google Drive link'
                                }
                                value={linkValue}
                                aria-label={`Sample video link ${idx + 1}`}
                                aria-invalid={Boolean(rowError)}
                                aria-describedby={rowError ? `sample-video-error-${idx}` : undefined}
                                onChange={(e) => handleSampleVideoChange(idx, e.target.value)}
                                onBlur={() => handleSampleVideoBlur(idx)}
                              />
                              {canRemove && (
                                <button
                                  type="button"
                                  className="sample-video-remove-btn"
                                  onClick={() => handleRemoveSampleVideo(idx)}
                                  aria-label={`Remove sample video link ${idx + 1}`}
                                  title="Remove video link"
                                >
                                  <Trash2 size={16} />
                                </button>
                              )}
                            </div>
                            {rowError && (
                              <span
                                id={`sample-video-error-${idx}`}
                                className="sample-video-error"
                                role="alert"
                              >
                                <AlertCircle size={14} />
                                <span>{rowError}</span>
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="sample-video-actions">
                      <button
                        type="button"
                        className="btn-add-cert sample-video-add-btn"
                        onClick={handleAddSampleVideo}
                        disabled={atMaxLimit}
                      >
                        <Plus size={16} />
                        <span>Add another video</span>
                      </button>
                      {atMaxLimit && (
                        <span className="sample-video-max-hint">Maximum {MAX_SAMPLE_VIDEO_LINKS} videos</span>
                      )}
                    </div>

                    <span className="field-hint">
                      Add 1 to 10 sample videos. This helps speed up review. Allowed hosts: YouTube, Vimeo, Google Drive.
                    </span>
                  </div>
                );
              })()}
            </div>
          )}

          {/* STEP 5: Courses & Expertise */}
          {activeStep === 5 && (
            <div className="form-section-content">
              <div className="form-section-header">
                <span className="section-badge">Section 5 of 7</span>
                <h1 className="section-title">Courses & Expertise</h1>
                <p className="section-subtitle">Outline your primary teaching domain and add your relevant certifications.</p>
              </div>

              <div className="form-group-field">
                <label className="field-label">Primary Teaching Category <span className="required-star">*</span></label>
                <SearchableSelect
                  value={formData.coursesExpertise.primaryCategory}
                  onChange={(val) => {
                    const updatedCoursesExp = {
                      ...formData.coursesExpertise,
                      primaryCategory: val,
                      primaryCategoryOther: val === 'Other' ? formData.coursesExpertise.primaryCategoryOther : ''
                    };
                    const updated = { ...formData, coursesExpertise: updatedCoursesExp };
                    setFormData(updated);
                    saveToServer(updated, activeStep);
                  }}
                  options={PRIMARY_CATEGORY_OPTIONS}
                  placeholder="Select primary category..."
                  allowCustom={false}
                />
              </div>

              {formData.coursesExpertise.primaryCategory === 'Other' && (
                <div className="form-group-field" style={{ marginTop: '0.75rem' }}>
                  <label className="field-label">Please specify your primary teaching category:</label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. Industry-focused software development"
                    value={formData.coursesExpertise.primaryCategoryOther}
                    onChange={(e) => handleInputChange('coursesExpertise', 'primaryCategoryOther', e.target.value)}
                  />
                </div>
              )}

              {/* Structured Certifications Section with Certificate Upload */}
              <div className="certifications-section-container" style={{ marginTop: '1.5rem' }}>
                <div className="field-label" style={{ marginBottom: '0.65rem', fontSize: '1rem', fontWeight: 700 }}>
                  Certifications
                </div>

                <div className="certifications-list">
                  {(formData.coursesExpertise.certifications || []).map((cert, idx) => (
                    <div key={idx} className="certification-card">
                      <div className="cert-info-main">
                        <span className="cert-name">{cert.name}</span>
                        <span className="cert-org">{cert.issuingOrganization}</span>
                        <span className="cert-dates">
                          {cert.issueDate ? `Issued ${cert.issueDate}` : ''}
                          {cert.doesNotExpire
                            ? ' · No expiration'
                            : cert.expirationDate
                              ? ` · Expires ${cert.expirationDate}`
                              : ''}
                        </span>
                        {cert.credentialId && (
                          <span className="cert-dates" style={{ marginTop: '0.15rem' }}>
                            Credential ID: {cert.credentialId}
                          </span>
                        )}

                        {/* Uploaded Certificate File Card */}
                        {cert.certificateFile?.url && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              marginTop: '8px',
                              padding: '8px 12px',
                              backgroundColor: 'var(--background)',
                              border: '1px solid var(--border)',
                              borderRadius: 'var(--radius-md, 6px)'
                            }}
                          >
                            <FileText size={16} style={{ color: 'var(--brand-primary)' }} />
                            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                              {cert.certificateFile.originalName || 'Certificate Document'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleViewPdf(cert.certificateFile.url, cert.certificateFile.originalName)}
                              style={{
                                marginLeft: 'auto',
                                fontSize: '0.8rem',
                                color: 'var(--brand-primary)',
                                textDecoration: 'underline',
                                fontWeight: 600,
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                                padding: 0
                              }}
                            >
                              View Certificate
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="cert-actions">
                        <button
                          type="button"
                          className="btn-upload-action"
                          style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                          onClick={() => handleOpenCertModal(idx)}
                        >
                          <Edit2 size={13} />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          className="btn-remove-action"
                          style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                          onClick={() => handleRemoveCert(idx)}
                        >
                          <Trash2 size={13} />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="btn-add-cert"
                  onClick={() => handleOpenCertModal()}
                >
                  <Plus size={16} />
                  <span>Add Certification</span>
                </button>
              </div>
            </div>
          )}

          {/* STEP 6: Documents */}
          {activeStep === 6 && (
            <div className="form-section-content">
              <div className="form-section-header">
                <span className="section-badge">Section 6 of 7</span>
                <h1 className="section-title">Documents & Credentials</h1>
                <p className="section-subtitle">Provide identification reference and upload your resume from your device.</p>
              </div>

              {/* Native Device Resume File Uploader Card */}
              <div className="resume-uploader-card">
                <input
                  type="file"
                  ref={resumeInputRef}
                  accept=".pdf,.doc,.docx"
                  style={{ display: 'none' }}
                  onChange={handleResumeUpload}
                />

                {formData.documents.resume?.url ? (
                  <div className="resume-attached-box">
                    <div className="resume-file-info">
                      <div className="resume-icon-circle">
                        <FileText size={22} />
                      </div>
                      <div>
                        <div className="resume-file-name">
                          {formData.documents.resume.originalName || 'Uploaded Resume'}
                        </div>
                        <div className="resume-file-size">
                          {formatFileSize(formData.documents.resume.size)}
                        </div>
                      </div>
                    </div>

                    <div className="resume-actions-group">
                      <button
                        type="button"
                        onClick={() => handleViewPdf(formData.documents.resume.url, formData.documents.resume.originalName)}
                        className="btn-upload-action"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.825rem' }}
                      >
                        <ExternalLink size={14} />
                        <span>View</span>
                      </button>

                      <button
                        type="button"
                        className="btn-upload-action"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.825rem' }}
                        onClick={() => resumeInputRef.current?.click()}
                      >
                        <Upload size={14} />
                        <span>Replace</span>
                      </button>

                      <button
                        type="button"
                        className="btn-remove-action"
                        style={{ padding: '0.4rem 0.75rem', fontSize: '0.825rem' }}
                        onClick={handleRemoveResume}
                      >
                        <Trash2 size={14} />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="resume-empty-box">
                    <div className="resume-icon-circle">
                      <FileText size={24} />
                    </div>
                    <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Resume / CV</span>
                    <span style={{ fontSize: '0.825rem', color: 'var(--text-secondary)' }}>
                      Upload PDF, DOC, or DOCX document (Max 10MB)
                    </span>
                    <button
                      type="button"
                      className="btn-upload-action"
                      style={{ marginTop: '0.5rem' }}
                      onClick={() => resumeInputRef.current?.click()}
                    >
                      <Upload size={15} />
                      <span>Upload Resume</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="form-group-field">
                <label className="field-label">Govt ID / Passport Reference <span className="required-star">*</span></label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="e.g. ID-987654321 or Document Reference Number"
                  value={formData.documents.idDocumentRef}
                  onChange={(e) => handleInputChange('documents', 'idDocumentRef', e.target.value)}
                  required
                />
              </div>

              <div className="form-group-field">
                <label className="field-label">Additional Notes for Reviewers</label>
                <textarea
                  className="field-textarea"
                  placeholder="Any additional details or special requests..."
                  value={formData.documents.additionalNotes}
                  onChange={(e) => handleInputChange('documents', 'additionalNotes', e.target.value)}
                />
              </div>
            </div>
          )}

          {/* STEP 7: Review & Submit (Single "Required information missing" Warning Per Incomplete Section) */}
          {activeStep === 7 && (
            <div className="form-section-content">
              <div className="form-section-header">
                <span className="section-badge">Section 7 of 7</span>
                <h1 className="section-title">Review & Submit Application</h1>
                <p className="section-subtitle">Please review your information before final submission.</p>
              </div>

              <div className="review-sections-list">
                {/* 1. Personal Information Summary */}
                <div className="review-section-card">
                  <div className="review-card-header">
                    <span className="review-card-title">
                      <User size={18} style={{ color: 'var(--brand-primary)' }} />
                      Personal Information
                    </span>
                    <button type="button" className="review-edit-btn" onClick={() => setActiveStep(1)}>Edit</button>
                  </div>
                  <div className="review-card-grid">
                    <div className="review-field-item">
                      <span className="review-field-label">Full Name</span>
                      <span className="review-field-val">{formData.personalInfo.fullName || 'Not provided'}</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Email</span>
                      <span className="review-field-val">{formData.personalInfo.email || 'Not provided'}</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Country</span>
                      <span className="review-field-val">{formData.personalInfo.country} ({formData.personalInfo.countryCode})</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Phone</span>
                      <span className="review-field-val">
                        {formData.personalInfo.phone
                          ? `${formData.personalInfo.countryCode} ${formData.personalInfo.phone}`
                          : 'Not provided'}
                      </span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Professional Title</span>
                      <span className="review-field-val">
                        {formData.personalInfo.professionalTitle === 'Other' ||
                          formData.personalInfo.professionalTitle === 'Other (Specify Custom Title)' ||
                          formData.personalInfo.professionalTitle?.toLowerCase().startsWith('other')
                          ? formData.personalInfo.professionalTitleOther || 'Not specified'
                          : formData.personalInfo.professionalTitle || 'Not provided'}
                      </span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Profile Photo</span>
                      <span className="review-field-val" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {photoFullUrl && !photoLoadError ? (
                          <>
                            <img
                              src={photoFullUrl}
                              alt="Profile"
                              style={{ width: '22px', height: '22px', borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--border)' }}
                            />
                            <span style={{ color: 'var(--color-success)', fontWeight: 600 }}>Uploaded</span>
                          </>
                        ) : (
                          <span style={{ color: 'var(--text-muted)', fontWeight: 500 }}>Optional / Default Avatar</span>
                        )}
                      </span>
                    </div>
                    <div className="review-field-item" style={{ gridColumn: '1 / -1' }}>
                      <span className="review-field-label">Short Instructor Bio</span>
                      <span className="review-field-val">
                        {formData.personalInfo.bio?.trim() ? (
                          formData.personalInfo.bio
                        ) : (
                          <span style={{ color: 'var(--color-error)', fontWeight: 600 }}>Not provided</span>
                        )}
                      </span>
                    </div>
                  </div>
                  {sectionErrors.personalInfo && (
                    <div className="review-section-warning">
                      <AlertCircle size={15} />
                      <span>Required information missing: {sectionMissingDetails.personalInfo.join(', ')}</span>
                    </div>
                  )}
                </div>

                {/* 2. Professional Information Summary */}
                <div className="review-section-card">
                  <div className="review-card-header">
                    <span className="review-card-title">
                      <Briefcase size={18} style={{ color: 'var(--brand-primary)' }} />
                      Professional Information
                    </span>
                    <button type="button" className="review-edit-btn" onClick={() => setActiveStep(2)}>Edit</button>
                  </div>
                  <div className="review-card-grid">
                    <div className="review-field-item">
                      <span className="review-field-label">Current Role</span>
                      <span className="review-field-val">{formData.professionalInfo.currentRole || 'Not provided'}</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Organization</span>
                      <span className="review-field-val">{formData.professionalInfo.organization || '—'}</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Experience</span>
                      <span className="review-field-val">{formData.professionalInfo.yearsOfExperience || 'Not provided'}</span>
                    </div>
                    <div className="review-field-item" style={{ gridColumn: '1 / -1' }}>
                      <span className="review-field-label">Key Skills</span>
                      <span className="review-field-val">
                        {(formData.professionalInfo.keySkills || []).join(', ') || '—'}
                      </span>
                    </div>
                  </div>
                  {sectionErrors.professionalInfo && (
                    <div className="review-section-warning">
                      <AlertCircle size={15} />
                      <span>Required information missing: {sectionMissingDetails.professionalInfo.join(', ')}</span>
                    </div>
                  )}
                </div>

                {/* 3. Education Summary */}
                <div className="review-section-card">
                  <div className="review-card-header">
                    <span className="review-card-title">
                      <GraduationCap size={18} style={{ color: 'var(--brand-primary)' }} />
                      Education
                    </span>
                    <button type="button" className="review-edit-btn" onClick={() => setActiveStep(3)}>Edit</button>
                  </div>
                  <div className="review-card-grid">
                    <div className="review-field-item">
                      <span className="review-field-label">Highest Degree</span>
                      <span className="review-field-val">
                        {formData.education.degree === 'Other'
                          ? formData.education.degreeOther || 'Not specified'
                          : formData.education.degree || 'Not provided'}
                      </span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Field of Study</span>
                      <span className="review-field-val">
                        {formData.education.fieldOfStudy === 'Other'
                          ? formData.education.fieldOfStudyOther || 'Not specified'
                          : formData.education.fieldOfStudy || 'Not provided'}
                      </span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Institution</span>
                      <span className="review-field-val">{formData.education.institution || 'Not provided'}</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Graduation Year</span>
                      <span className="review-field-val">{formData.education.graduationYear || '—'}</span>
                    </div>
                  </div>
                  {sectionErrors.education && (
                    <div className="review-section-warning">
                      <AlertCircle size={15} />
                      <span>Required information missing: {sectionMissingDetails.education.join(', ')}</span>
                    </div>
                  )}
                </div>

                {/* 4. Teaching Experience Summary */}
                <div className="review-section-card">
                  <div className="review-card-header">
                    <span className="review-card-title">
                      <Video size={18} style={{ color: 'var(--brand-primary)' }} />
                      Teaching Experience
                    </span>
                    <button type="button" className="review-edit-btn" onClick={() => setActiveStep(4)}>Edit</button>
                  </div>
                  <div className="review-card-grid">
                    <div className="review-field-item">
                      <span className="review-field-label">Prior Experience</span>
                      <span className="review-field-val">{formData.teachingExperience.priorExperience || 'Not provided'}</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Target Level</span>
                      <span className="review-field-val">{formData.teachingExperience.targetStudentLevel || '—'}</span>
                    </div>
                    <div className="review-field-item" style={{ gridColumn: '1 / -1' }}>
                      <span className="review-field-label">Primary Teaching Style</span>
                      <span className="review-field-val">
                        {(formData.teachingExperience.primaryTeachingStyles || []).join(', ') || 'Not provided'}
                        {formData.teachingExperience.primaryTeachingStyleOther
                          ? ` (${formData.teachingExperience.primaryTeachingStyleOther})`
                          : ''}
                      </span>
                    </div>
                    <div className="review-field-item" style={{ gridColumn: '1 / -1' }}>
                      <span className="review-field-label">Sample Video Links</span>
                      {(() => {
                        const reviewLinks = resolveSampleVideoLinks(formData.teachingExperience);
                        if (reviewLinks.length === 0) {
                          return <span className="review-field-val">Not provided</span>;
                        }
                        return (
                          <ol className="review-sample-video-list">
                            {reviewLinks.map((url, idx) => (
                              <li key={`${url}-${idx}`} className="review-sample-video-item">
                                <a
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="review-sample-video-link"
                                >
                                  <span className="review-sample-video-url">{url}</span>
                                  <span className="review-sample-video-host">{getSampleVideoHostLabel(url)}</span>
                                  <ExternalLink size={14} className="review-sample-video-icon" />
                                </a>
                              </li>
                            ))}
                          </ol>
                        );
                      })()}
                    </div>
                  </div>
                  {sectionErrors.teachingExperience && (
                    <div className="review-section-warning">
                      <AlertCircle size={15} />
                      <span>Required information missing: {sectionMissingDetails.teachingExperience.join(', ')}</span>
                    </div>
                  )}
                </div>

                {/* 5. Courses & Expertise Summary */}
                <div className="review-section-card">
                  <div className="review-card-header">
                    <span className="review-card-title">
                      <Award size={18} style={{ color: 'var(--brand-primary)' }} />
                      Courses & Expertise
                    </span>
                    <button type="button" className="review-edit-btn" onClick={() => setActiveStep(5)}>Edit</button>
                  </div>
                  <div className="review-card-grid">
                    <div className="review-field-item">
                      <span className="review-field-label">Primary Category</span>
                      <span className="review-field-val">
                        {formData.coursesExpertise.primaryCategory === 'Other'
                          ? formData.coursesExpertise.primaryCategoryOther || 'Not specified'
                          : formData.coursesExpertise.primaryCategory || 'Not provided'}
                      </span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Certifications</span>
                      <span className="review-field-val">
                        {(formData.coursesExpertise.certifications || []).length > 0
                          ? `${formData.coursesExpertise.certifications.length} Certifications Added`
                          : '—'}
                      </span>
                    </div>
                  </div>
                  {sectionErrors.coursesExpertise && (
                    <div className="review-section-warning">
                      <AlertCircle size={15} />
                      <span>Required information missing: {sectionMissingDetails.coursesExpertise.join(', ')}</span>
                    </div>
                  )}
                </div>

                {/* 6. Documents Summary */}
                <div className="review-section-card">
                  <div className="review-card-header">
                    <span className="review-card-title">
                      <CheckCircle2 size={18} style={{ color: 'var(--brand-primary)' }} />
                      Documents
                    </span>
                    <button type="button" className="review-edit-btn" onClick={() => setActiveStep(6)}>Edit</button>
                  </div>
                  <div className="review-card-grid">
                    <div className="review-field-item">
                      <span className="review-field-label">ID Document Ref</span>
                      <span className="review-field-val">{formData.documents.idDocumentRef || 'Not provided'}</span>
                    </div>
                    <div className="review-field-item">
                      <span className="review-field-label">Resume</span>
                      <span className="review-field-val">
                        {formData.documents.resume?.url
                          ? formData.documents.resume.originalName || 'Attached Document'
                          : 'Not provided'}
                      </span>
                    </div>
                  </div>
                  {sectionErrors.documents && (
                    <div className="review-section-warning">
                      <AlertCircle size={15} />
                      <span>Required information missing: {sectionMissingDetails.documents.join(', ')}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Form Actions Footer Bar */}
          <div className="form-actions-bar">
            {activeStep > 1 ? (
              <button type="button" className="btn-secondary-prev" onClick={handleBack}>
                <ArrowLeft size={16} />
                <span>Back</span>
              </button>
            ) : <div />}

            {activeStep < 7 ? (
              <button type="button" className="btn-primary-next" onClick={handleSaveAndContinue}>
                <span>Save & Continue</span>
                <ArrowRight size={16} />
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary-next"
                onClick={handleSubmitApplication}
                disabled={submitting || hasReviewErrors}
                title={hasReviewErrors ? 'Please complete all missing required fields above' : ''}
              >
                {submitting ? (
                  <span>{appStatus === 'changes_requested' ? 'Resubmitting Application...' : 'Submitting Application...'}</span>
                ) : (
                  <>
                    <span>{appStatus === 'changes_requested' ? 'Resubmit Application' : 'Submit Application'}</span>
                    <CheckCircle2 size={18} />
                  </>
                )}
              </button>
            )}
          </div>
        </section>
      </main>

      {/* Certification Add/Edit Modal */}
      {showCertModal && (
        <div className="cert-modal-backdrop" onClick={() => setShowCertModal(false)}>
          <div className="cert-modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="cert-modal-header">
              <h3 className="cert-modal-title">
                {editingCertIndex !== null ? 'Edit Certification' : 'Add Certification'}
              </h3>
              <button
                type="button"
                className="skill-tag-remove-btn"
                style={{ width: 24, height: 24 }}
                onClick={() => setShowCertModal(false)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="cert-modal-body">
              {/* In-place Modal Validation Warning */}
              {certModalError && (
                <div className="cert-modal-warning">
                  <AlertCircle size={14} />
                  <span>{certModalError}</span>
                </div>
              )}

              <div className="form-group-field">
                <label className="field-label">Certification Name <span className="required-star">*</span></label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="e.g. AWS Certified Developer"
                  value={certForm.name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCertForm({ ...certForm, name: val });
                    if (val.trim() && certForm.issuingOrganization.trim()) {
                      setCertModalError('');
                    }
                  }}
                  required
                />
              </div>

              <div className="form-group-field">
                <label className="field-label">Issuing Organization <span className="required-star">*</span></label>
                <input
                  type="text"
                  className="field-input"
                  placeholder="e.g. Amazon Web Services"
                  value={certForm.issuingOrganization}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCertForm({ ...certForm, issuingOrganization: val });
                    if (val.trim() && certForm.name.trim()) {
                      setCertModalError('');
                    }
                  }}
                  required
                />
              </div>

              <div className="form-grid-2col">
                <div className="form-group-field">
                  <label className="field-label">Issue Date</label>
                  <input
                    type="date"
                    className="field-input"
                    value={certForm.issueDate}
                    onChange={(e) => setCertForm({ ...certForm, issueDate: e.target.value })}
                  />
                </div>

                {!certForm.doesNotExpire && (
                  <div className="form-group-field">
                    <label className="field-label">Expiration Date</label>
                    <input
                      type="date"
                      className="field-input"
                      value={certForm.expirationDate}
                      onChange={(e) => setCertForm({ ...certForm, expirationDate: e.target.value })}
                    />
                  </div>
                )}
              </div>

              <label className="checkbox-label-row">
                <input
                  type="checkbox"
                  checked={certForm.doesNotExpire}
                  onChange={(e) =>
                    setCertForm({
                      ...certForm,
                      doesNotExpire: e.target.checked,
                      expirationDate: e.target.checked ? '' : certForm.expirationDate
                    })
                  }
                />
                <span>This credential does not expire</span>
              </label>

              <div className="form-grid-2col">
                <div className="form-group-field">
                  <label className="field-label">Credential ID</label>
                  <input
                    type="text"
                    className="field-input"
                    placeholder="e.g. ABC123456"
                    value={certForm.credentialId}
                    onChange={(e) => setCertForm({ ...certForm, credentialId: e.target.value })}
                  />
                </div>

                <div className="form-group-field">
                  <label className="field-label">Credential URL</label>
                  <input
                    type="url"
                    className="field-input"
                    placeholder="https://example.com/verify/ABC123456"
                    value={certForm.credentialUrl}
                    onChange={(e) => setCertForm({ ...certForm, credentialUrl: e.target.value })}
                  />
                </div>
              </div>

              {/* Native Certificate File Upload Field */}
              <div className="form-group-field">
                <label className="field-label">Certificate File (.pdf format only) <span style={{ color: '#ef4444' }}>*</span></label>
                <input
                  type="file"
                  ref={certFileInputRef}
                  accept=".pdf,application/pdf"
                  style={{ display: 'none' }}
                  onChange={handleCertFileUpload}
                />

                {certForm.certificateFile?.url ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      backgroundColor: 'var(--background)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-md, 8px)'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <FileText size={18} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {certForm.certificateFile.originalName || 'Certificate Document'}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                          {formatFileSize(certForm.certificateFile.size)}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn-upload-action"
                        style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                        onClick={() => handleViewPdf(certForm.certificateFile.url, certForm.certificateFile.originalName)}
                      >
                        <ExternalLink size={13} />
                        <span>View</span>
                      </button>

                      <button
                        type="button"
                        className="btn-upload-action"
                        style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                        onClick={() => certFileInputRef.current?.click()}
                        disabled={certUploading}
                      >
                        <Upload size={13} />
                        <span>Replace</span>
                      </button>

                      <button
                        type="button"
                        className="btn-remove-action"
                        style={{ padding: '0.35rem 0.65rem', fontSize: '0.8rem' }}
                        onClick={handleRemoveCertFile}
                      >
                        <Trash2 size={13} />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="btn-upload-action"
                    style={{ width: '100%', justifyContent: 'center', padding: '9px 12px' }}
                    onClick={() => certFileInputRef.current?.click()}
                    disabled={certUploading}
                  >
                    <Upload size={15} />
                    <span>{certUploading ? 'Uploading Certificate...' : 'Upload Certificate'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="cert-modal-footer">
              <button
                type="button"
                className="btn-secondary-prev"
                onClick={() => setShowCertModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn-primary-next"
                onClick={handleSaveCert}
              >
                Save Certification
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Document / Certificate Canvas Viewer Modal (GUARANTEES ZERO DEVICE DOWNLOADS) */}
      {pdfPreview.isOpen && (
        <div
          className="cert-modal-backdrop"
          onClick={handleClosePdfPreview}
          style={{ zIndex: 1200 }}
        >
          <div
            className="cert-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            style={{
              maxWidth: '920px',
              width: '95%',
              height: '88vh',
              maxHeight: '88vh',
              display: 'flex',
              flexDirection: 'column',
              padding: 0,
              overflow: 'hidden',
              borderRadius: '12px'
            }}
          >
            {/* Modal Header */}
            <div
              className="cert-modal-header"
              style={{
                padding: '0.85rem 1.25rem',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 200px' }}>
                <FileText size={18} style={{ color: 'var(--brand-primary)', flexShrink: 0 }} />
                <h3
                  className="cert-modal-title"
                  style={{
                    fontSize: '1rem',
                    margin: 0,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}
                >
                  {pdfPreview.title || 'Document Preview'}
                </h3>
              </div>

              {/* PDF Toolbar: Pagination and Zoom Controls */}
              {pdfPreview.isPdf && !pdfLoading && !pdfError && (
                <div className="pdf-modal-toolbar">
                  {/* Pagination */}
                  {pdfNumPages > 1 && (
                    <div className="pdf-toolbar-group">
                      <button
                        type="button"
                        className="pdf-toolbar-btn"
                        onClick={() => setPdfPageNum((prev) => Math.max(prev - 1, 1))}
                        disabled={pdfPageNum <= 1}
                        title="Previous Page"
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span className="pdf-toolbar-page-info">
                        Page {pdfPageNum} of {pdfNumPages}
                      </span>
                      <button
                        type="button"
                        className="pdf-toolbar-btn"
                        onClick={() => setPdfPageNum((prev) => Math.min(prev + 1, pdfNumPages))}
                        disabled={pdfPageNum >= pdfNumPages}
                        title="Next Page"
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  )}

                  {/* Zoom */}
                  <div className="pdf-toolbar-group">
                    <button
                      type="button"
                      className="pdf-toolbar-btn"
                      onClick={() => setPdfScale((prev) => Math.max(prev - 0.2, 0.6))}
                      disabled={pdfScale <= 0.65}
                      title="Zoom Out"
                    >
                      <ZoomOut size={16} />
                    </button>
                    <span className="pdf-toolbar-page-info" style={{ minWidth: '42px', textAlign: 'center' }}>
                      {Math.round(pdfScale * 100)}%
                    </span>
                    <button
                      type="button"
                      className="pdf-toolbar-btn"
                      onClick={() => setPdfScale((prev) => Math.min(prev + 0.2, 2.2))}
                      disabled={pdfScale >= 2.15}
                      title="Zoom In"
                    >
                      <ZoomIn size={16} />
                    </button>
                  </div>
                </div>
              )}

              {/* Close Button */}
              <button
                type="button"
                className="skill-tag-remove-btn"
                style={{ width: 30, height: 30, borderRadius: '50%', flexShrink: 0 }}
                onClick={handleClosePdfPreview}
                aria-label="Close preview"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body: Pure Canvas or Image (Never downloads) */}
            <div className="pdf-preview-canvas-container">
              {pdfLoading && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', margin: 'auto' }}>
                  <Loader2 size={32} className="spin-animation" style={{ color: 'var(--brand-primary)' }} />
                  <span style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>Rendering document preview...</span>
                </div>
              )}

              {pdfError && (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', margin: 'auto', textAlign: 'center', maxWidth: '400px' }}>
                  <AlertCircle size={32} style={{ color: 'var(--color-error)' }} />
                  <span style={{ fontSize: '0.9rem', color: 'var(--color-error)' }}>{pdfError}</span>
                </div>
              )}

              {pdfPreview.isPdf && (
                <canvas
                  ref={pdfCanvasRef}
                  className="pdf-canvas-element"
                  style={{ display: pdfLoading || pdfError ? 'none' : 'block' }}
                />
              )}

              {pdfPreview.isImage && (
                <img
                  src={pdfPreview.url}
                  alt={pdfPreview.title || 'Certificate Preview'}
                  className="pdf-image-element"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Logout Confirmation Modal */}
      <LogoutModal
        isOpen={showLogoutModal}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={handleSaveAndExitConfirm}
      />
    </div>
  );
};
