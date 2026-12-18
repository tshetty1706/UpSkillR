const nodemailer = require('nodemailer');

let sharedTransporter = null;
let lastCredsSignature = '';

const getSmtpCredentials = () => {
  const emailUser = (process.env.EMAIL_USER || '').trim();
  const emailPass = (process.env.EMAIL_PASS || '').replace(/\s+/g, '');
  return { emailUser, emailPass };
};

/**
 * Returns the shared Gmail SMTP transporter configured from environment variables.
 * Never logs or exposes credential values.
 */
const getEmailTransporter = () => {
  const { emailUser, emailPass } = getSmtpCredentials();
  if (!emailUser || !emailPass) {
    console.warn('[EMAIL SERVICE] SMTP credentials incomplete (EMAIL_USER or EMAIL_PASS missing).');
    return null;
  }

  const credsSig = `${emailUser}:${emailPass.length}`;
  if (!sharedTransporter || lastCredsSignature !== credsSig) {
    lastCredsSignature = credsSig;
    console.log(
      `[EMAIL SERVICE] Configuring Gmail SMTP (smtp.gmail.com:465) | User configured: ${!!emailUser} | Pass length: ${emailPass.length}`
    );

    sharedTransporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      pool: true,
      maxConnections: 3,
      maxMessages: 100,
      family: 4,
      auth: {
        user: emailUser,
        pass: emailPass
      }
    });

    sharedTransporter.verify((err) => {
      if (err) {
        console.warn('[EMAIL SERVICE] SMTP verify failed:', err.code || err.message);
      } else {
        console.log('[EMAIL SERVICE] Gmail SMTP transporter verified.');
      }
    });
  }

  return sharedTransporter;
};

const escapeHtml = (str) =>
  String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const dispatchEmail = async ({ to, subject, text, html }) => {
  const { emailUser } = getSmtpCredentials();
  const transporter = getEmailTransporter();

  if (!transporter || !emailUser) {
    return {
      success: false,
      recipient: to,
      subject,
      error: 'Email service is not configured (missing EMAIL_USER or EMAIL_PASS).'
    };
  }

  if (!to || typeof to !== 'string' || !to.trim()) {
    return {
      success: false,
      recipient: '',
      subject,
      error: 'Recipient email address is missing.'
    };
  }

  try {
    const info = await transporter.sendMail({
      from: `"UpSkillR Admin" <${emailUser}>`,
      replyTo: emailUser,
      to: to.trim(),
      subject,
      text,
      html
    });
    return {
      success: true,
      recipient: to.trim(),
      subject,
      messageId: info.messageId || ''
    };
  } catch (err) {
    console.error(`[EMAIL SERVICE] Failed sending "${subject}" to ${to}:`, err.code || err.message);
    return {
      success: false,
      recipient: to.trim(),
      subject,
      error: err.message || 'SMTP delivery failed.'
    };
  }
};

exports.sendInstructorApprovalEmail = async ({ to, fullName }) => {
  const { buildClientUrl } = require('../utils/authCookie');
  const safeName = escapeHtml(fullName || 'Instructor');
  const subject = 'Your UpSkillR Instructor Application Has Been Approved!';
  const dashboardUrl = buildClientUrl('/instructor/dashboard');

  const text = `Hello ${fullName || 'Instructor'},\n\nCongratulations! Your UpSkillR Instructor Application has been approved.\n\nYou can now access your Instructor Dashboard to create and publish courses, manage learners, and track analytics:\n${dashboardUrl}\n\nWelcome aboard!\nThe UpSkillR Team`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <div style="margin-bottom: 18px;">
        <span style="display: inline-block; padding: 4px 12px; border-radius: 999px; background: #dcfce7; color: #166534; font-size: 12px; font-weight: 700;">Application Approved</span>
      </div>
      <h2 style="margin: 0 0 12px; font-size: 21px; color: #0f172a;">Welcome to UpSkillR Instructor Studio!</h2>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        Hello <strong>${safeName}</strong>,
      </p>
      <p style="margin: 0 0 16px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        Your UpSkillR Instructor Application has been reviewed and <strong>approved</strong> by our administration team. You can now access your Instructor Dashboard to create courses, upload lessons, and reach learners.
      </p>
      <div style="margin: 22px 0;">
        <a href="${dashboardUrl}" style="display: inline-block; padding: 12px 22px; background: #16a34a; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; border-radius: 8px;">Go to Instructor Dashboard</a>
      </div>
      <p style="margin: 0; font-size: 12.5px; color: #64748b;">
        Best regards,<br/>The UpSkillR Team
      </p>
    </div>
  `;

  return dispatchEmail({ to, subject, text, html });
};

exports.sendInstructorRejectionEmail = async ({ to, fullName, reason = '' }) => {
  const safeName = escapeHtml(fullName || 'Applicant');
  const trimmedReason = String(reason || '').trim();
  const safeReason = escapeHtml(trimmedReason);
  const subject = 'Update on Your UpSkillR Instructor Application';

  const reasonText = trimmedReason ? `\n\nReason provided by the review team:\n${trimmedReason}` : '';
  const text = `Hello ${fullName || 'Applicant'},\n\nThank you for your interest in teaching on UpSkillR. After careful review, we regret to inform you that your instructor application has been rejected at this time.${reasonText}\n\nIf you have any questions, please contact the UpSkillR administration team.\n\nBest regards,\nThe UpSkillR Team`;

  const reasonHtml = trimmedReason
    ? `<div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 14px 16px; margin: 16px 0;">
         <div style="font-size: 12px; font-weight: 700; color: #9f1239; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 6px;">Admin Review Feedback</div>
         <p style="margin: 0; font-size: 14px; line-height: 1.55; color: #881337; white-space: pre-line;">${safeReason}</p>
       </div>`
    : '';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">Update on Your Instructor Application</h2>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        Hello <strong>${safeName}</strong>,
      </p>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        Thank you for applying to become an instructor on UpSkillR. After careful review, we regret to inform you that your application was not approved at this time.
      </p>
      ${reasonHtml}
      <p style="margin: 16px 0 0; font-size: 12.5px; color: #64748b;">
        Best regards,<br/>The UpSkillR Team
      </p>
    </div>
  `;

  return dispatchEmail({ to, subject, text, html });
};

exports.sendInstructorChangesRequestedEmail = async ({ to, fullName, instructions }) => {
  const { buildClientUrl } = require('../utils/authCookie');
  const safeName = escapeHtml(fullName || 'Applicant');
  const trimmedInstructions = String(instructions || '').trim();
  const safeInstructions = escapeHtml(trimmedInstructions);
  const subject = 'Action Required – Update Your UpSkillR Instructor Application';
  const appUrl = buildClientUrl('/instructor/application');

  const text = `Hello ${fullName || 'Applicant'},\n\nOur administration team reviewed your UpSkillR Instructor Application and requested updates before it can be approved.\n\nRequested Changes:\n${trimmedInstructions}\n\nPlease sign in to your UpSkillR Instructor Application page, make the requested updates, and resubmit your application:\n${appUrl}\n\nBest regards,\nThe UpSkillR Team`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <div style="margin-bottom: 18px;">
        <span style="display: inline-block; padding: 4px 12px; border-radius: 999px; background: #fef3c7; color: #92400e; font-size: 12px; font-weight: 700;">Changes Requested</span>
      </div>
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">Updates Needed on Your Instructor Application</h2>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        Hello <strong>${safeName}</strong>,
      </p>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        An administrator has reviewed your instructor application and requested the following changes before approval:
      </p>
      <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 14px 16px; margin: 16px 0;">
        <div style="font-size: 12px; font-weight: 700; color: #92400e; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 6px;">Requested Changes</div>
        <p style="margin: 0; font-size: 14px; line-height: 1.55; color: #78350f; white-space: pre-line;">${safeInstructions}</p>
      </div>
      <p style="margin: 0 0 16px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        You can view these instructions directly in your application portal, update the required sections, and resubmit your application for review.
      </p>
      <div style="margin: 22px 0;">
        <a href="${appUrl}" style="display: inline-block; padding: 12px 22px; background: #16a34a; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; border-radius: 8px;">Update &amp; Resubmit Application</a>
      </div>
      <p style="margin: 0; font-size: 12.5px; color: #64748b;">
        Best regards,<br/>The UpSkillR Team
      </p>
    </div>
  `;

  return dispatchEmail({ to, subject, text, html });
};

exports.sendInstructorAdminMessageEmail = async ({ to, fullName, subject = '', message = '', sentAt = new Date() }) => {
  const safeName = escapeHtml(fullName || 'Instructor');
  const trimmedSubject = String(subject || '').trim();
  const emailSubject = trimmedSubject
    ? `Important Message from UpSkillR Administration: ${trimmedSubject}`
    : 'Important Message from UpSkillR Administration';
  const safeSubject = escapeHtml(trimmedSubject);
  const safeMessage = escapeHtml(message);
  const formattedDate = new Date(sentAt).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });

  const text = `Hello ${fullName || 'Instructor'},\n\nYou have received a message from UpSkillR Administration (${formattedDate}):\n${trimmedSubject ? `\nSubject: ${trimmedSubject}\n` : ''}\n${message}\n\nBest regards,\nUpSkillR Administration`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <div style="margin-bottom: 16px;">
        <span style="display: inline-block; padding: 4px 12px; border-radius: 999px; background: #fee2e2; color: #991b1b; font-size: 12px; font-weight: 700;">Administration Notice</span>
      </div>
      <h2 style="margin: 0 0 10px; font-size: 20px; color: #0f172a;">Important Message from UpSkillR Administration</h2>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        Hello <strong>${safeName}</strong>,
      </p>
      <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 16px; margin: 16px 0;">
        ${safeSubject ? `<div style="font-size: 14px; font-weight: 700; color: #0f172a; margin-bottom: 8px;">${safeSubject}</div>` : ''}
        <p style="margin: 0; font-size: 14px; line-height: 1.6; color: #334155; white-space: pre-line;">${safeMessage}</p>
        <div style="margin-top: 12px; font-size: 12px; color: #64748b;">Sent on ${escapeHtml(formattedDate)}</div>
      </div>
      <p style="margin: 0; font-size: 12.5px; color: #64748b;">
        Best regards,<br/>UpSkillR Administration
      </p>
    </div>
  `;

  return dispatchEmail({ to, subject: emailSubject, text, html });
};

exports.sendInactivityWarningEmail = async ({ to, fullName, warningNumber, inactiveDays, thresholdDays, scheduledPauseAt = null }) => {
  const { buildClientUrl } = require('../utils/authCookie');
  const safeName = escapeHtml(fullName || 'Instructor');
  const isSecond = warningNumber >= 2;
  const pauseDateStr = scheduledPauseAt
    ? new Date(scheduledPauseAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : '5 days from today';
  const subject = isSecond
    ? 'Final Inactivity Warning (2/2): Action Required Within 5 Days'
    : 'Inactivity Warning (1/2): Action Required on Your UpSkillR Instructor Account';
  const dashboardUrl = buildClientUrl('/instructor/dashboard');

  const text = isSecond
    ? `Hello ${fullName || 'Instructor'},\n\nThis is your second and final inactivity warning (Warning 2/2) for your ongoing UpSkillR courses (${inactiveDays} days inactive).\n\nYour instructor account will be automatically paused after 5 days (scheduled pause date: ${pauseDateStr}) if you continue to remain inactive.\n\nPlease upload new content to your eligible ongoing courses to restore activity and avoid account pausing:\n${dashboardUrl}\n\nBest regards,\nUpSkillR Administration`
    : `Hello ${fullName || 'Instructor'},\n\nThis is Warning 1 of 2 regarding inactivity on your ongoing UpSkillR courses (${inactiveDays} days inactive; configured threshold: ${thresholdDays} days).\n\nPlease upload new course content (videos, resources, lessons, quizzes, or assessments) to any ongoing enrolled course to reset your inactivity status and avoid further warnings:\n${dashboardUrl}\n\nBest regards,\nUpSkillR Administration`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; color: #0f172a;">
      <div style="margin-bottom: 16px;">
        <span style="display: inline-block; padding: 4px 12px; border-radius: 999px; background: ${isSecond ? '#fee2e2' : '#fef3c7'}; color: ${isSecond ? '#991b1b' : '#92400e'}; font-size: 12px; font-weight: 700;">
          ${isSecond ? 'Warning 2/2 — Final Warning (5-Day Notice)' : 'Warning 1/2 — Inactivity Notice'}
        </span>
      </div>
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #0f172a;">${escapeHtml(subject)}</h2>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        Hello <strong>${safeName}</strong>,
      </p>
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #334155;">
        ${isSecond
          ? `This is your <strong>second and final inactivity warning</strong>. Your ongoing enrolled courses have remained inactive for <strong>${inactiveDays} days</strong>. Your instructor account will be <strong>automatically paused after 5 days</strong> (scheduled pause date: <strong>${escapeHtml(pauseDateStr)}</strong>) if you continue to remain inactive.`
          : `We noticed your ongoing enrolled courses have had no new content activity for <strong>${inactiveDays} days</strong> (threshold: ${thresholdDays} days). Please upload new lessons, videos, resources, or assessments to reset your inactivity status.`
        }
      </p>
      ${isSecond ? `<p style="margin: 0 0 14px; font-size: 14px; line-height: 1.55; color: #334155;">Upload new content to any eligible ongoing course before <strong>${escapeHtml(pauseDateStr)}</strong> to restore activity and avoid account pausing.</p>` : ''}
      <div style="margin: 20px 0;"><a href="${dashboardUrl}" style="display: inline-block; padding: 12px 22px; background: #16a34a; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; border-radius: 8px;">Go to Instructor Studio</a></div>
      <p style="margin: 0; font-size: 12.5px; color: #64748b;">
        Best regards,<br/>UpSkillR Administration
      </p>
    </div>
  `;

  return dispatchEmail({ to, subject, text, html });
};

exports.verifySmtpConnection = async () => {
  const transporter = getEmailTransporter();
  if (!transporter) return { ok: false, error: 'Missing EMAIL_USER or EMAIL_PASS' };
  try {
    await transporter.verify();
    return { ok: true };
  } catch (err) {
    return { ok: false, code: err.code, error: err.message };
  }
};
