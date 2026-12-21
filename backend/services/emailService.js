const nodemailer = require('nodemailer');

const hasSmtpConfig = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);

let transporter = null;
const getTransporter = () => {
    if (!transporter) {
        transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: parseInt(process.env.SMTP_PORT || '587', 10),
            secure: process.env.SMTP_SECURE === 'true',
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });
    }
    return transporter;
};

const fromAddress = () => `"${process.env.SMTP_FROM_NAME || 'SAKSHAM Support'}" <${process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER}>`;

/**
 * Send a generic email. Without SMTP config (local dev) the message is only
 * summarised in the server log — the body is not printed.
 * @returns {Promise<boolean>} true when actually sent
 */
const sendMail = async ({ to, subject, html, text }) => {
    if (!hasSmtpConfig()) {
        console.log(`[EmailService] (dev, SMTP not configured) Would send "${subject}" to ${to}`);
        return false;
    }
    await getTransporter().sendMail({ from: fromAddress(), to, subject, html, text });
    return true;
};

/**
 * Send doctor onboarding email with login URL and temporary password.
 * If SMTP environment variables are configured, dispatches real email via nodemailer.
 * If SMTP environment variables are missing (local dev), cleanly logs credentials to console.
 */
const sendDoctorOnboardingEmail = async ({ email, name, tempPassword, loginUrl }) => {
    const emailSubject = 'Welcome to SAKSHAM Platform — Your Medical Authority Account Credentials';
    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px; background-color: #ffffff;">
        <div style="background-color: #064e3b; color: #ffffff; padding: 16px 20px; border-radius: 6px 6px 0 0; text-align: center;">
          <h2 style="margin: 0; font-size: 20px;">SAKSHAM Disability Certification Platform</h2>
        </div>
        <div style="padding: 24px 20px; color: #1e293b;">
          <p style="font-size: 16px; font-weight: bold; margin-top: 0;">Dear Dr. ${name},</p>
          <p style="font-size: 14px; line-height: 1.5; color: #334155;">
            An account has been created for you as a <strong>Medical Authority / Doctor</strong> on the SAKSHAM Disability Certification & Support Platform.
          </p>
          <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 6px; padding: 16px; margin: 20px 0;">
            <p style="margin: 0 0 8px 0; font-size: 13px; font-weight: bold; color: #475569; text-transform: uppercase; letter-spacing: 0.05em;">Your Login Credentials</p>
            <p style="margin: 4px 0; font-size: 14px;"><strong>Login Email:</strong> <span style="font-family: monospace; font-size: 15px;">${email}</span></p>
            <p style="margin: 4px 0; font-size: 14px;"><strong>Temporary Password:</strong> <span style="font-family: monospace; font-size: 15px; background: #e2e8f0; padding: 2px 6px; border-radius: 4px; color: #0f172a;">${tempPassword}</span></p>
            <p style="margin: 4px 0; font-size: 14px;"><strong>Login Portal:</strong> <a href="${loginUrl}" style="color: #047857; text-decoration: underline;">${loginUrl}</a></p>
          </div>
          <div style="background-color: #fffbe6; border-left: 4px solid #f59e0b; padding: 12px; margin-bottom: 20px;">
            <p style="margin: 0; font-size: 13px; color: #b45309; line-height: 1.4;">
              <strong>Security Action Required:</strong> Upon your first login, you will be required to change your temporary password immediately before accessing applicant cases or platform features.
            </p>
          </div>
          <p style="font-size: 13px; color: #64748b; margin-bottom: 0;">
            If you did not expect this email, please report it to your institution's Medical Administrator.
          </p>
        </div>
        <div style="border-top: 1px solid #e2e8f0; padding-top: 12px; text-align: center; font-size: 12px; color: #94a3b8;">
          © ${new Date().getFullYear()} SAKSHAM Disability Certification Platform. All rights reserved.
        </div>
      </div>
    `;

    if (hasSmtpConfig()) {
        await getTransporter().sendMail({
            from: fromAddress(),
            to: email,
            subject: emailSubject,
            html: emailHtml,
        });
    } else {
        // Local development mode fallback — log formatted onboarding box
        console.log('\n======================================================');
        console.log('   [SAKSHAM EMAIL SERVICE — DOCTOR ONBOARDING]');
        console.log('======================================================');
        console.log(` To: ${name} <${email}>`);
        console.log(` Subject: ${emailSubject}`);
        console.log(` Temporary Password: ${tempPassword}`);
        console.log(` Login URL: ${loginUrl}`);
        console.log('======================================================\n');
    }
};

module.exports = {
    sendDoctorOnboardingEmail,
    sendMail,
    hasSmtpConfig,
};
