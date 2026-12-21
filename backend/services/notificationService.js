const User = require('../models/User');
const { sendMail } = require('./emailService');

/**
 * Applicant notifications (W-18).
 *
 * Called from the Application post-save hook whenever the status changes, and from the
 * certificate controller on issue / revoke. Every function here is best-effort:
 * callers fire-and-forget, so a mail failure never blocks the workflow.
 *
 * Disable entirely with NOTIFICATIONS_ENABLED=false.
 */

const enabled = () => process.env.NOTIFICATIONS_ENABLED !== 'false';

const portalUrl = () => process.env.FRONTEND_PUBLIC_URL || process.env.FRONTEND_URL || 'http://localhost:5173';

const escapeHtml = (value) => String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// What the applicant is told for each status. Statuses not listed send no email.
const STATUS_MESSAGES = {
    SUBMITTED: {
        subject: 'Application received',
        body: 'We have received your disability certificate application. The Medical Authority will review it shortly.',
    },
    UNDER_REVIEW: {
        subject: 'Application under review',
        body: 'The Medical Authority has started reviewing your application.',
    },
    DOCTOR_ASSIGNED: {
        subject: 'Doctor assigned to your application',
        body: 'A medical officer has been assigned to review your documents.',
    },
    DOCUMENTS_REQUESTED: {
        subject: 'Action needed: additional documents requested',
        body: 'The doctor reviewing your case has asked for additional documents. Please sign in and upload them so your application can continue.',
        action: true,
    },
    ASSESSMENT_SCHEDULED: {
        subject: 'Physical assessment scheduled',
        body: 'Your physical assessment has been scheduled. Please sign in to see the date, time slot and assigned doctor.',
        action: true,
    },
    EVALUATION_SUBMITTED: {
        subject: 'Assessment completed',
        body: 'The doctor has completed your assessment. The Medical Authority will now make a final decision.',
    },
    SECONDARY_REVIEW: {
        subject: 'Application sent for a second medical review',
        body: 'The Medical Authority has assigned your application to another doctor for an independent second review.',
    },
    APPROVED: {
        subject: 'Application approved',
        body: 'Your application has been approved. Your digital disability certificate will be issued shortly.',
    },
    REJECTED: {
        subject: 'Application decision',
        body: 'The Medical Authority has made a final decision on your application. Please sign in to see the details and remarks.',
        action: true,
    },
};

const renderEmail = ({ name, heading, body, reference, extra = '' }) => `
  <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
    <div style="background-color: #064e3b; color: #ffffff; padding: 16px 20px; border-radius: 6px 6px 0 0; text-align: center;">
      <h2 style="margin: 0; font-size: 20px;">SAKSHAM Disability Certification Platform</h2>
    </div>
    <div style="padding: 24px 20px; color: #1e293b;">
      <p style="font-size: 16px; font-weight: bold; margin-top: 0;">Dear ${escapeHtml(name)},</p>
      <h3 style="font-size: 16px; margin: 0 0 8px 0; color: #064e3b;">${escapeHtml(heading)}</h3>
      <p style="font-size: 14px; line-height: 1.5; color: #334155;">${escapeHtml(body)}</p>
      ${reference ? `<p style="font-size: 13px; color: #475569;">Reference: <strong style="font-family: monospace;">${escapeHtml(reference)}</strong></p>` : ''}
      ${extra}
      <p style="margin: 24px 0 0 0;">
        <a href="${escapeHtml(portalUrl())}/login" style="background: #047857; color: #ffffff; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-size: 14px;">Open SAKSHAM portal</a>
      </p>
    </div>
    <div style="border-top: 1px solid #e2e8f0; padding-top: 12px; text-align: center; font-size: 12px; color: #94a3b8;">
      This is an automated message. Please do not reply. © ${new Date().getFullYear()} SAKSHAM
    </div>
  </div>
`;

const loadApplicant = (userId) => User.findById(userId).select('name email');

/**
 * Email the applicant about the application's new status.
 * Medical details (percentages, doctor remarks) are deliberately left out of the
 * email; the applicant reads them after signing in.
 */
const notifyApplicationStatusChange = async (application) => {
    if (!enabled()) return;
    const message = STATUS_MESSAGES[application.status];
    if (!message) return;

    const applicant = await loadApplicant(application.applicant?._id || application.applicant);
    if (!applicant?.email) return;

    const reference = application._id.toString().slice(-8).toUpperCase();
    let extra = '';
    if (application.status === 'ASSESSMENT_SCHEDULED' && application.assessmentStartAt) {
        const when = new Date(application.assessmentStartAt).toLocaleString('en-IN', {
            dateStyle: 'full',
            timeStyle: 'short',
            timeZone: 'Asia/Kolkata',
        });
        extra = `<p style="font-size: 14px; color: #334155;">Scheduled for: <strong>${escapeHtml(when)} (IST)</strong></p>`;
    }

    await sendMail({
        to: applicant.email,
        subject: `SAKSHAM: ${message.subject} (Ref ${reference})`,
        html: renderEmail({ name: applicant.name, heading: message.subject, body: message.body, reference, extra }),
    });
};

/** Certificate issued / revoked / re-issued. `event` is 'ISSUED' | 'REVOKED'. */
const notifyCertificateEvent = async (certificate, event) => {
    if (!enabled()) return;
    const applicant = await loadApplicant(certificate.user?._id || certificate.user);
    if (!applicant?.email) return;

    const issued = event === 'ISSUED';
    const heading = issued
        ? (certificate.replaces ? 'Your certificate has been re-issued' : 'Your disability certificate has been issued')
        : 'Your certificate has been revoked';
    const body = issued
        ? 'Your digital disability certificate is now registered on the blockchain registry. You can download it from "My Certificates".'
        : 'Your disability certificate has been revoked by the Medical Authority and is no longer valid. Please sign in or contact the Medical Authority for details.';

    await sendMail({
        to: applicant.email,
        subject: `SAKSHAM: ${heading}`,
        html: renderEmail({ name: applicant.name, heading, body, reference: certificate.certificateNumber }),
    });
};

/** Fire-and-forget wrapper used by controllers */
const notifySafely = (promiseFactory, label) => {
    Promise.resolve()
        .then(promiseFactory)
        .catch((err) => console.error(`[Notification] ${label} failed:`, err.message));
};

module.exports = {
    notifyApplicationStatusChange,
    notifyCertificateEvent,
    notifySafely,
    STATUS_MESSAGES,
};
