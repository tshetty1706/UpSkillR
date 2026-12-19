const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const InstructorApplication = require('../model/InstructorApplication');
const Instructor = require('../model/Instructor');
const InstructorMessage = require('../model/InstructorMessage');
const { uploadBufferToCloudinary, deleteCloudinaryAsset } = require('./mediaController');
const { streamDocumentToResponse } = require('../utils/documentProxyHelper');
const { resolveEffectiveSampleVideoLinks, validateSampleVideoLinks } = require('../utils/sampleVideoLinks');

/**
 * Helper to hydrate an application document with canonical instructor identity fields.
 * Ensures backward compatibility with frontend consumers without duplicating fields in MongoDB.
 */
function hydrateApplicationWithInstructor(application, instructor) {
  const appObj = application.toObject ? application.toObject() : { ...application };
  const source = application || instructor || {};
  appObj.personalInfo = {
    ...(appObj.personalInfo || {}),
    fullName: source.fullName || '',
    email: source.email || '',
    photoUrl: source.avatar || '',
    bio: source.bio || ''
  };
  appObj.professionalInfo = {
    ...(appObj.professionalInfo || {}),
    keySkills: source.keySkills || []
  };
  const effectiveLinks = resolveEffectiveSampleVideoLinks(appObj.teachingExperience);
  appObj.teachingExperience = {
    ...(appObj.teachingExperience || {}),
    sampleVideoLinks: effectiveLinks,
    sampleVideoUrl: effectiveLinks[0] || ''
  };
  return appObj;
}

/**
 * Get current instructor application and status
 * GET /api/instructor/application
 */
exports.getApplication = async (req, res) => {
  try {
    const userId = req.user.id;

    let application = await InstructorApplication.findById(userId);
    if (!application) {
      application = await InstructorApplication.findOne({ instructorId: userId });
    }
    if (!application) {
      return res.status(404).json({ success: false, message: 'Instructor application not found.' });
    }
    const instructor = application.instructorId
      ? await Instructor.findById(application.instructorId)
      : null;

    if (!application) {
      // Initialize fresh application companion document
      application = new InstructorApplication({
        instructorId,
        applicationStatus: 'not_started',
        currentSection: 1,
        personalInfo: {
          phone: '',
          country: 'India',
          countryCode: '+91',
          professionalTitle: instructor.designation || '',
          professionalTitleOther: '',
          location: ''
        },
        professionalInfo: {
          currentRole: instructor.designation || '',
          organization: '',
          yearsOfExperience: '',
          linkedinUrl: '',
          websiteUrl: ''
        }
      });
      await application.save();
    }

    const hydratedApplication = hydrateApplicationWithInstructor(application, instructor);

    return res.status(200).json({
      success: true,
      applicationStatus: application.applicationStatus,
      accountStatus: instructor?.accountStatus || 'active',
      pauseReason: instructor?.pauseReason || '',
      changesRequestedReason: application.changesRequestedReason || '',
      changesRequestedAt: application.changesRequestedAt || null,
      rejectionReason: application.rejectionReason || '',
      rejectedAt: application.rejectedAt || null,
      approvedAt: application.approvedAt || null,
      application: hydratedApplication
    });
  } catch (error) {
    console.error('Error fetching instructor application:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to fetch instructor application details.'
    });
  }
};

/**
 * Auto-save / Update application section data
 * PUT /api/instructor/application
 */
exports.updateApplication = async (req, res) => {
  try {
    const instructorId = req.user.id;
    const {
      personalInfo,
      professionalInfo,
      education,
      teachingExperience,
      coursesExpertise,
      documents,
      currentSection
    } = req.body;

    let application = await InstructorApplication.findById(instructorId);
    if (!application) {
      application = await InstructorApplication.findOne({ instructorId });
    }
    const instructor = application?.instructorId
      ? await Instructor.findById(application.instructorId)
      : null;
    if (instructor && instructor.accountStatus === 'paused') {
      return res.status(403).json({
        success: false,
        isPaused: true,
        accountStatus: 'paused',
        message: 'Your instructor account has temporarily been paused by the administrator. Please contact the admin for further assistance.'
      });
    }

    if (!application) {
      application = new InstructorApplication({
        instructorId,
        applicationStatus: 'draft',
        currentSection: currentSection || 1
      });
    }

    if (['pending', 'submitted', 'rejected'].includes(application.applicationStatus)) {
      return res.status(403).json({
        success: false,
        message: 'Your application cannot be modified in its current status.',
        applicationStatus: application.applicationStatus
      });
    }

    // 1. Personal Information Handling
    if (personalInfo) {
      // Canonical Application Updates:
      if (typeof personalInfo.fullName === 'string' && personalInfo.fullName.trim()) {
        application.fullName = personalInfo.fullName.trim();
      }
      if (personalInfo.bio !== undefined && typeof personalInfo.bio === 'string') {
        application.bio = personalInfo.bio.trim();
      }
      if (personalInfo.photoUrl !== undefined) {
        application.avatar = personalInfo.photoUrl || '';
      }
      if (personalInfo.professionalTitle !== undefined) {
        const title = personalInfo.professionalTitle?.trim() || '';
        const titleOther = personalInfo.professionalTitleOther?.trim() || '';
        const isOther = title === 'Other' || title.toLowerCase().startsWith('other');
        application.designation = isOther && titleOther ? titleOther : title;
      }

      // Application-specific personalInfo fields (No redundant fullName/email/bio/photoUrl)
      const currentPersonalInfo = application.personalInfo ? application.personalInfo.toObject() : {};
      application.personalInfo = {
        ...currentPersonalInfo,
        ...(personalInfo.phone !== undefined ? { phone: personalInfo.phone } : {}),
        ...(personalInfo.country !== undefined ? { country: personalInfo.country } : {}),
        ...(personalInfo.countryCode !== undefined ? { countryCode: personalInfo.countryCode } : {}),
        ...(personalInfo.professionalTitle !== undefined ? { professionalTitle: personalInfo.professionalTitle } : {}),
        ...(personalInfo.professionalTitleOther !== undefined ? { professionalTitleOther: personalInfo.professionalTitleOther } : {}),
        ...(personalInfo.location !== undefined ? { location: personalInfo.location } : {})
      };
      application.markModified('personalInfo');
    }

    // 2. Professional Information Handling
    if (professionalInfo) {
      // Canonical Instructor Key Skills Update:
      if (professionalInfo.keySkills !== undefined) {
        let skills = [];
        if (Array.isArray(professionalInfo.keySkills)) {
          skills = professionalInfo.keySkills.map((s) => String(s).trim()).filter(Boolean);
        } else if (typeof professionalInfo.keySkills === 'string') {
          skills = professionalInfo.keySkills.split(',').map((s) => s.trim()).filter(Boolean);
        }
        application.keySkills = skills;
      }

      // Application-specific professionalInfo fields (No redundant keySkills)
      const currentProfInfo = application.professionalInfo ? application.professionalInfo.toObject() : {};
      application.professionalInfo = {
        ...currentProfInfo,
        ...(professionalInfo.currentRole !== undefined ? { currentRole: professionalInfo.currentRole } : {}),
        ...(professionalInfo.organization !== undefined ? { organization: professionalInfo.organization } : {}),
        ...(professionalInfo.yearsOfExperience !== undefined ? { yearsOfExperience: professionalInfo.yearsOfExperience } : {}),
        ...(professionalInfo.linkedinUrl !== undefined ? { linkedinUrl: professionalInfo.linkedinUrl } : {}),
        ...(professionalInfo.websiteUrl !== undefined ? { websiteUrl: professionalInfo.websiteUrl } : {})
      };
      application.markModified('professionalInfo');
    }

    // 3. Education
    if (education) {
      application.education = { ...application.education.toObject(), ...education };
      application.markModified('education');
    }

    // 4. Teaching Experience (strict server-side validation for sampleVideoLinks)
    if (teachingExperience) {
      const currentTeach = application.teachingExperience ? application.teachingExperience.toObject() : {};
      const nextTeach = { ...currentTeach, ...teachingExperience };

      // Resolve incoming links: prefer sampleVideoLinks array; fall back to legacy sampleVideoUrl string
      let rawLinks;
      if (teachingExperience.sampleVideoLinks !== undefined) {
        rawLinks = teachingExperience.sampleVideoLinks;
      } else if (teachingExperience.sampleVideoUrl !== undefined) {
        if (typeof teachingExperience.sampleVideoUrl !== 'string') {
          return res.status(400).json({
            success: false,
            message: 'sampleVideoUrl must be a string URL.'
          });
        }
        rawLinks = teachingExperience.sampleVideoUrl.trim() ? [teachingExperience.sampleVideoUrl] : [];
      }

      if (rawLinks !== undefined) {
        const validation = validateSampleVideoLinks(rawLinks, { allowEmpty: true });
        if (!validation.ok) {
          return res.status(400).json({
            success: false,
            message: validation.message,
            errors: validation.errors,
            itemErrors: validation.itemErrors
          });
        }
        nextTeach.sampleVideoLinks = validation.links;
        nextTeach.sampleVideoUrl = validation.links[0] || '';
      }

      application.teachingExperience = nextTeach;
      application.markModified('teachingExperience');
    }

    // 5. Courses & Expertise
    if (coursesExpertise) {
      const currentCoursesExpertise = application.coursesExpertise ? application.coursesExpertise.toObject() : {};
      application.coursesExpertise = { ...currentCoursesExpertise, ...coursesExpertise };
      if (coursesExpertise.certifications) {
        application.coursesExpertise.certifications = coursesExpertise.certifications;
      }
      application.markModified('coursesExpertise');
    }

    // 6. Documents
    if (documents) {
      const currentDocuments = application.documents ? application.documents.toObject() : {};
      application.documents = { ...currentDocuments, ...documents };
      if (documents.resume) {
        application.documents.resume = documents.resume;
      }
      if (documents.idDocumentRef !== undefined) {
        application.documents.idDocumentRef = documents.idDocumentRef;
      }
      application.markModified('documents');
    }

    if (currentSection) {
      application.currentSection = currentSection;
    }

    // Transition status to draft if previously not_started
    if (application.applicationStatus === 'not_started') {
      application.applicationStatus = 'draft';
    }

    if (instructor) {
      await instructor.save();
    }
    await application.save();

    const hydratedApplication = hydrateApplicationWithInstructor(application, instructor);

    return res.status(200).json({
      success: true,
      message: 'Application progress saved successfully.',
      applicationStatus: application.applicationStatus,
      application: hydratedApplication,
      user: {
        id: instructor?._id || application._id,
        fullName: instructor?.fullName || application.fullName,
        email: instructor?.email || application.email,
        avatar: instructor?.avatar || application.avatar,
        designation: instructor?.designation || application.designation,
        bio: instructor?.bio || application.bio,
        keySkills: instructor?.keySkills || application.keySkills,
        applicationStatus: application.applicationStatus
      }
    });
  } catch (error) {
    console.error('Error auto-saving instructor application:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to save application data. Please try again.'
    });
  }
};

/**
 * Upload Profile Photo (Operates canonically on Instructor.avatar)
 * POST /api/instructor/application/upload/photo
 */
exports.uploadPhoto = async (req, res) => {
  try {
    const instructorId = req.user.id;
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please select an image file to upload.' });
    }

    let photoUrl = '';
    let photoPublicId = '';

    // Direct Cloudinary upload
    try {
      const uploadResult = await uploadBufferToCloudinary(
        req.file.buffer,
        req.file.mimetype,
        req.file.originalname,
        'instructor_photos'
      );
      if (uploadResult && uploadResult.secure_url && !uploadResult.secure_url.startsWith('data:')) {
        photoUrl = uploadResult.secure_url;
        photoPublicId = uploadResult.public_id || '';
      }
    } catch (cErr) {
      console.warn('Cloudinary upload error:', cErr.message);
    }

    if (!photoUrl) {
      return res.status(502).json({
        success: false,
        message: 'Failed to upload profile photo to Cloudinary. Please try again.'
      });
    }

    const instructor = await Instructor.findById(instructorId);
    const prevAvatar = instructor?.avatar || '';
    const prevAvatarPublicId = instructor?.avatarPublicId || '';
    if (instructor) {
      instructor.avatar = photoUrl;
      instructor.avatarPublicId = photoPublicId;
      await instructor.save();
    }

    let application = await InstructorApplication.findById(instructorId);
    if (!application) {
      application = await InstructorApplication.findOne({ instructorId });
    }
    if (!application) {
      application = new InstructorApplication({ instructorId, applicationStatus: 'draft' });
    }
    application.avatar = photoUrl;
    application.avatarPublicId = photoPublicId;
    if (application.applicationStatus === 'not_started') {
      application.applicationStatus = 'draft';
    }
    await application.save();

    if (prevAvatarPublicId || prevAvatar) {
      const prevTarget = prevAvatarPublicId || prevAvatar;
      if (prevTarget && (!photoPublicId || prevTarget !== photoPublicId)) {
        deleteCloudinaryAsset(prevTarget, 'image').catch(() => { });
      }
      if (prevAvatar && prevAvatar.startsWith('/uploads/')) {
        const oldPath = path.resolve(__dirname, '..', prevAvatar.replace(/^\//, ''));
        const uploadsRoot = path.resolve(__dirname, '..', 'uploads');
        if (oldPath.startsWith(uploadsRoot + path.sep) && fs.existsSync(oldPath)) {
          try { fs.unlinkSync(oldPath); } catch (_) { }
        }
      }
    }

    const hydratedApplication = hydrateApplicationWithInstructor(application, instructor);

    return res.status(200).json({
      success: true,
      message: 'Profile photo uploaded successfully!',
      photoUrl: instructor?.avatar || application.avatar,
      avatar: instructor?.avatar || application.avatar,
      application: hydratedApplication
    });
  } catch (error) {
    console.error('Error uploading photo:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to upload photo.' });
  }
};

/**
 * Remove Profile Photo (Operates canonically on Instructor.avatar)
 * DELETE /api/instructor/application/upload/photo
 */
exports.removePhoto = async (req, res) => {
  try {
    const instructorId = req.user.id;

    const instructor = await Instructor.findById(instructorId);
    if (instructor) {
      if (instructor.avatarPublicId || (instructor.avatar && !instructor.avatar.startsWith('/uploads/'))) {
        await deleteCloudinaryAsset(instructor.avatarPublicId || instructor.avatar);
      } else if (instructor.avatar && instructor.avatar.startsWith('/uploads/')) {
        const localPath = path.join(__dirname, '..', instructor.avatar);
        if (fs.existsSync(localPath)) {
          try { fs.unlinkSync(localPath); } catch (e) { }
        }
      }
      instructor.avatar = '';
      instructor.avatarPublicId = '';
      await instructor.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Profile photo removed. Default profile icon restored.',
      photoUrl: '',
      avatar: ''
    });
  } catch (error) {
    console.error('Error removing photo:', error);
    return res.status(500).json({ success: false, message: 'Failed to remove photo.' });
  }
};

/**
 * Upload Resume Document
 * POST /api/instructor/application/upload/resume
 */
exports.uploadResume = async (req, res) => {
  try {
    const instructorId = req.user.id;
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please select a resume file (PDF/DOC/DOCX) to upload.' });
    }

    const uploadResult = await uploadBufferToCloudinary(
      req.file.buffer,
      req.file.mimetype,
      req.file.originalname,
      'instructor_resumes'
    );
    const resumeUrl = uploadResult.secure_url;
    const resumeObj = {
      url: resumeUrl,
      publicId: uploadResult.public_id,
      originalName: req.file.originalname,
      size: req.file.size,
      mimeType: req.file.mimetype
    };

    let application = await InstructorApplication.findById(instructorId);
    if (!application) {
      application = await InstructorApplication.findOne({ instructorId });
    }
    if (!application) {
      application = new InstructorApplication({ instructorId, applicationStatus: 'draft' });
    }

    application.documents = {
      ...application.documents.toObject(),
      resume: resumeObj
    };
    application.markModified('documents');
    if (application.applicationStatus === 'not_started') {
      application.applicationStatus = 'draft';
    }
    await application.save();

    const instructor = await Instructor.findById(instructorId);
    const hydratedApplication = instructor ? hydrateApplicationWithInstructor(application, instructor) : application;

    return res.status(200).json({
      success: true,
      message: 'Resume uploaded successfully!',
      resume: resumeObj,
      application: hydratedApplication
    });
  } catch (error) {
    console.error('Error uploading resume:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to upload resume.' });
  }
};

/**
 * Remove Resume Document
 * DELETE /api/instructor/application/upload/resume
 */
exports.removeResume = async (req, res) => {
  try {
    const instructorId = req.user.id;

    let application = await InstructorApplication.findOne({ instructorId });
    if (application) {
      application.documents = {
        ...application.documents.toObject(),
        resume: { url: '', originalName: '', size: 0, mimeType: '' }
      };
      application.markModified('documents');
      await application.save();
    }

    return res.status(200).json({
      success: true,
      message: 'Resume removed.',
      resume: { url: '', originalName: '', size: 0, mimeType: '' }
    });
  } catch (error) {
    console.error('Error removing resume:', error);
    return res.status(500).json({ success: false, message: 'Failed to remove resume.' });
  }
};

/**
 * Upload Certification File
 * POST /api/instructor/application/upload/certificate
 */
exports.uploadCertificate = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: 'Please select a certificate file (PDF/JPG/PNG/WEBP) to upload.' });
    }

    const uploadResult = await uploadBufferToCloudinary(
      req.file.buffer,
      req.file.mimetype,
      req.file.originalname,
      'instructor_certificates'
    );
    const certificateUrl = uploadResult.secure_url;
    const certFileObj = {
      url: certificateUrl,
      publicId: uploadResult.public_id,
      originalName: req.file.originalname,
      size: req.file.size,
      mimeType: req.file.mimetype
    };

    return res.status(200).json({
      success: true,
      message: 'Certificate uploaded successfully!',
      certificateFile: certFileObj
    });
  } catch (error) {
    console.error('Error uploading certificate:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to upload certificate file.' });
  }
};

/**
 * Remove Certification File
 * DELETE /api/instructor/application/upload/certificate
 */
exports.removeCertificate = async (req, res) => {
  try {
    const targetUrl = req.body?.url || req.body?.fileUrl || req.query?.url;
    const publicId = req.body?.publicId;

    if (publicId || (targetUrl && targetUrl.includes('cloudinary.com'))) {
      const isPdf = typeof targetUrl === 'string' && targetUrl.endsWith('.pdf');
      deleteCloudinaryAsset(publicId || targetUrl, isPdf ? 'raw' : 'image').catch(() => { });
    } else if (targetUrl && targetUrl.startsWith('/uploads/')) {
      try {
        const filePath = path.join(__dirname, '..', targetUrl);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      } catch (fErr) { }
    }

    return res.status(200).json({
      success: true,
      message: 'Certificate file reference removed.',
      certificateFile: { url: '', originalName: '', size: 0, mimeType: '' }
    });
  } catch (error) {
    console.error('Error removing certificate file:', error);
    return res.status(500).json({ success: false, message: 'Failed to remove certificate file.' });
  }
};

/**
 * Validate & Submit application
 * POST /api/instructor/application/submit
 */
exports.submitApplication = async (req, res) => {
  try {
    const instructorId = req.user.id;

    let application = await InstructorApplication.findById(instructorId);
    if (!application) {
      application = await InstructorApplication.findOne({ instructorId });
    }
    const instructor = application?.instructorId
      ? await Instructor.findById(application.instructorId)
      : null;
    if (instructor && instructor.accountStatus === 'paused') {
      return res.status(403).json({
        success: false,
        isPaused: true,
        accountStatus: 'paused',
        message: 'Your instructor account has temporarily been paused by the administrator. Please contact the admin for further assistance.'
      });
    }
    if (!application) {
      return res.status(400).json({
        success: false,
        message: 'Please complete all required application sections before submitting.'
      });
    }

    if (['pending', 'submitted', 'rejected'].includes(application.applicationStatus)) {
      return res.status(400).json({
        success: false,
        message: `Application has already been ${application.applicationStatus === 'submitted' ? 'submitted' : application.applicationStatus}.`,
        applicationStatus: application.applicationStatus
      });
    }

    // Check required fields from canonical InstructorApplication record
    if (!application.fullName?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Full Name is required before submitting your application.'
      });
    }

    if (!application.email?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Email address is required.'
      });
    }

    const pInfo = application.personalInfo || {};
    const isOtherTitle = pInfo.professionalTitle === 'Other' || pInfo.professionalTitle?.toLowerCase().startsWith('other');
    const bioValue = instructor?.bio ?? application.bio;
    if (
      !pInfo.phone?.trim() ||
      !pInfo.professionalTitle?.trim() ||
      (isOtherTitle && !pInfo.professionalTitleOther?.trim()) ||
      !bioValue?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please complete all required fields in Personal Information (including Professional Title, Phone Number, and Bio) before submitting.'
      });
    }

    const profInfo = application.professionalInfo || {};
    const keySkillsValue = instructor?.keySkills?.length ? instructor.keySkills : application.keySkills;
    if (!profInfo.currentRole?.trim() || !profInfo.yearsOfExperience?.trim() || !keySkillsValue || keySkillsValue.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Please complete all required fields in Professional Information (including Current Role, Experience, and Key Skills) before submitting.'
      });
    }

    const eduInfo = application.education || {};
    if (!eduInfo.degree?.trim() || !eduInfo.institution?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please complete Education details before submitting.'
      });
    }

    const teachInfo = application.teachingExperience || {};
    if (!teachInfo.priorExperience?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please complete Teaching Experience details before submitting.'
      });
    }

    const effectiveLinks = resolveEffectiveSampleVideoLinks(teachInfo);
    const linkValidation = validateSampleVideoLinks(effectiveLinks, { allowEmpty: false });
    if (!linkValidation.ok) {
      return res.status(400).json({
        success: false,
        message: linkValidation.message,
        errors: linkValidation.errors,
        itemErrors: linkValidation.itemErrors
      });
    }
    application.teachingExperience.sampleVideoLinks = linkValidation.links;
    application.teachingExperience.sampleVideoUrl = linkValidation.links[0] || '';

    const courseInfo = application.coursesExpertise || {};
    if (!courseInfo.primaryCategory?.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Please complete Courses & Expertise section before submitting.'
      });
    }

    const docInfo = application.documents || {};
    if (!docInfo.idDocumentRef?.trim() && !docInfo.resume?.url) {
      return res.status(400).json({
        success: false,
        message: 'Please provide an ID Document Reference or upload a Resume before submitting.'
      });
    }

    // Update canonical application status to pending for Admin review
    const isResubmission = application.applicationStatus === 'changes_requested';
    application.applicationStatus = 'pending';
    if (!application.submittedAt) {
      application.submittedAt = new Date();
    }
    if (isResubmission) {
      application.resubmittedAt = new Date();
    }
    application.activityLog = Array.isArray(application.activityLog) ? application.activityLog : [];
    application.activityLog.push({
      action: isResubmission ? 'Application Resubmitted' : 'Application Submitted',
      details: isResubmission
        ? 'Applicant updated their application and resubmitted for administrative review.'
        : 'Applicant completed and submitted the instructor application for administrative review.',
      actorName: instructor?.fullName || application.fullName || 'Applicant',
      actorRole: 'instructor',
      statusAfter: 'pending',
      createdAt: new Date()
    });

    // Ensure designation is aligned with the submitted title
    const resolvedTitle = isOtherTitle && pInfo.professionalTitleOther?.trim()
      ? pInfo.professionalTitleOther.trim()
      : (pInfo.professionalTitle || '');
    if (resolvedTitle && !application.designation) {
      application.designation = resolvedTitle;
    }
    await application.save();

    if (instructor) {
      if (resolvedTitle && !instructor.designation) {
        instructor.designation = resolvedTitle;
      }
      await instructor.save();
    }

    return res.status(200).json({
      success: true,
      isResubmission,
      message: isResubmission
        ? 'Your updated application has been resubmitted for administrative review.'
        : 'Your Instructor Application has been submitted and is now pending administrative review.',
      applicationStatus: 'pending',
      user: {
        id: instructor?._id || application._id,
        fullName: instructor?.fullName || application.fullName,
        email: instructor?.email || application.email,
        role: instructor?.role || application.role || 'instructor',
        isVerified: instructor?.isVerified ?? application.isVerified,
        avatar: instructor?.avatar || application.avatar,
        designation: instructor?.designation || application.designation,
        bio: instructor?.bio || application.bio,
        keySkills: instructor?.keySkills || application.keySkills,
        applicationStatus: 'pending',
        accountStatus: instructor?.accountStatus || 'active'
      }
    });
  } catch (error) {
    console.error('Error submitting instructor application:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to submit application. Please try again.'
    });
  }
};

/**
 * Stream/Proxy PDF or document for in-app inline preview (avoids CORS and Cloudinary PDF ACL 401s)
 * GET /api/instructor/application/preview-proxy?url=...
 */
exports.previewProxy = async (req, res) => {
  try {
    return await streamDocumentToResponse({
      fileUrl: req.query.url,
      filename: req.query.filename || '',
      download: req.query.download === '1' || req.query.download === 'true',
      res
    });
  } catch (error) {
    console.error('Error in previewProxy:', error.message);
    if (!res.headersSent) {
      return res.status(500).json({ success: false, message: 'Could not load document preview.' });
    }
  }
};

/**
 * GET /api/instructor/application/messages
 * Fetches admin messages strictly belonging to the logged-in approved active instructor.
 */
async function resolveInstructorCandidateIds(instructorId) {
  const candidateIds = [instructorId];
  const [instDoc, appDoc] = await Promise.all([
    Instructor.findById(instructorId).select('applicationId').lean().catch(() => null),
    InstructorApplication.findOne({
      $or: [{ _id: instructorId }, { instructorId }]
    }).select('_id instructorId').lean().catch(() => null)
  ]);
  if (instDoc?.applicationId) candidateIds.push(instDoc.applicationId);
  if (appDoc?._id) candidateIds.push(appDoc._id);
  if (appDoc?.instructorId) candidateIds.push(appDoc.instructorId);
  return candidateIds;
}

exports.getInstructorMessages = async (req, res) => {
  try {
    const candidateIds = await resolveInstructorCandidateIds(req.user.id);

    const [messages, unreadCount] = await Promise.all([
      InstructorMessage.find({ instructorId: { $in: candidateIds }, deletedByInstructor: { $ne: true } }).sort({ createdAt: -1 }).lean(),
      InstructorMessage.countDocuments({ instructorId: { $in: candidateIds }, deletedByInstructor: { $ne: true }, isReadByInstructor: false })
    ]);
    return res.status(200).json({
      success: true,
      unreadCount,
      messages
    });
  } catch (error) {
    console.error('getInstructorMessages error:', error);
    return res.status(500).json({ success: false, message: 'Failed to load admin messages.' });
  }
};

/**
 * PATCH /api/instructor/application/messages/:id/read
 */
exports.markInstructorMessageRead = async (req, res) => {
  try {
    const candidateIds = await resolveInstructorCandidateIds(req.user.id);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid message ID.' });
    }
    const msg = await InstructorMessage.findOneAndUpdate(
      { _id: id, instructorId: { $in: candidateIds } },
      { $set: { isReadByInstructor: true, readAt: new Date() } },
      { new: true }
    );
    if (!msg) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }
    const unreadCount = await InstructorMessage.countDocuments({ instructorId: { $in: candidateIds }, isReadByInstructor: false });
    return res.status(200).json({ success: true, unreadCount, messageRecord: msg });
  } catch (error) {
    console.error('markInstructorMessageRead error:', error);
    return res.status(500).json({ success: false, message: 'Failed to update message status.' });
  }
};

/**
 * PATCH /api/instructor/application/messages/read-all
 */
exports.markAllInstructorMessagesRead = async (req, res) => {
  try {
    const candidateIds = await resolveInstructorCandidateIds(req.user.id);
    await InstructorMessage.updateMany(
      { instructorId: { $in: candidateIds }, isReadByInstructor: false },
      { $set: { isReadByInstructor: true, readAt: new Date() } }
    );
    return res.status(200).json({ success: true, unreadCount: 0 });
  } catch (error) {
    console.error('markAllInstructorMessagesRead error:', error);
    return res.status(500).json({ success: false, message: 'Failed to mark messages as read.' });
  }
};

/**
 * DELETE /api/instructor/application/messages/:id
 * Soft-deletes for instructor; permanently deletes if admin also deleted it.
 */
exports.deleteInstructorMessage = async (req, res) => {
  try {
    const candidateIds = await resolveInstructorCandidateIds(req.user.id);
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid message ID.' });
    }
    const msg = await InstructorMessage.findOne({ _id: id, instructorId: { $in: candidateIds } });
    if (!msg || msg.deletedByInstructor) {
      return res.status(404).json({ success: false, message: 'Message not found.' });
    }
    // Special rule: if instructor is the sender and admin has NOT read it yet, retract & permanently delete
    if (msg.senderRole === 'instructor' && !msg.readAt) {
      await InstructorMessage.deleteOne({ _id: id });
      return res.status(200).json({ success: true, retracted: true, message: 'Unread message retracted and deleted.' });
    }
    if (msg.deletedByAdmin) {
      await InstructorMessage.deleteOne({ _id: id });
    } else {
      await InstructorMessage.updateOne({ _id: id }, { $set: { deletedByInstructor: true } });
    }
    return res.status(200).json({ success: true, retracted: false, message: 'Message deleted.' });
  } catch (error) {
    console.error('deleteInstructorMessage error:', error);
    return res.status(500).json({ success: false, message: 'Failed to delete message.' });
  }
};

/**
 * POST /api/instructor/application/contact-admin
 * Allows a paused instructor to send a message to the administrator.
 */
exports.submitPausedInstructorMessage = async (req, res) => {
  try {
    const instructorId = req.user.id;
    let instructor = await Instructor.findById(instructorId)
      .populate('applicationId', 'fullName email')
      .select('fullName email accountStatus applicationId');

    if (!instructor) {
      instructor = await Instructor.findOne({ applicationId: instructorId })
        .populate('applicationId', 'fullName email')
        .select('fullName email accountStatus applicationId');
    }

    if (!instructor) {
      const appDoc = await InstructorApplication.findById(instructorId).select('instructorId').lean();
      if (appDoc?.instructorId) {
        instructor = await Instructor.findById(appDoc.instructorId)
          .populate('applicationId', 'fullName email')
          .select('fullName email accountStatus applicationId');
      }
    }

    if (!instructor) {
      return res.status(404).json({ success: false, message: 'Instructor account not found.' });
    }

    const subject = typeof req.body?.subject === 'string' ? req.body.subject.trim() : '';
    const messageText = typeof req.body?.message === 'string' ? req.body.message.trim() : '';

    if (!subject) {
      return res.status(400).json({ success: false, message: 'Subject is required.' });
    }
    if (!messageText) {
      return res.status(400).json({ success: false, message: 'Message content is required.' });
    }

    const saved = await InstructorMessage.create({
      instructorId: instructor._id,
      senderRole: 'instructor',
      senderName: instructor.fullName || instructor.applicationId?.fullName || 'Instructor',
      senderEmail: instructor.email || instructor.applicationId?.email || '',
      subject,
      message: messageText,
      isReadByInstructor: true
    });

    return res.status(201).json({
      success: true,
      message: 'Your message has been sent to the administrator.',
      submittedMessage: saved
    });
  } catch (error) {
    console.error('submitPausedInstructorMessage error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send message to administrator.' });
  }
};
