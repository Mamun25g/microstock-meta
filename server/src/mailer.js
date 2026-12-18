'use strict';

// Email notifications (new signup -> admin). Configured purely from env.
//
// Preferred: Resend HTTPS API (works on hosts like Render free that block
// outbound SMTP ports):
//   RESEND_API_KEY  API key from https://resend.com (free plan is enough)
//   MAIL_FROM       optional sender; defaults to
//                   'Microstock Meta <onboarding@resend.dev>' (Resend's
//                   shared test sender — can only send to the email address
//                   the Resend account was created with, which is exactly
//                   what we want: notifications go to ADMIN_EMAIL only).
//
// Fallback: SMTP (used only when RESEND_API_KEY is not set):
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM (optional)
//   For Gmail: SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, SMTP_USER=your
//   Gmail address, SMTP_PASS=a 16-character Gmail App Password (not your
//   normal password).
//
// If neither is configured, mail is disabled and the server works exactly
// as before (signups just stay pending for admin-panel approval).

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildSignupMessage({ to, name, email, approveUrl, rejectUrl }) {
  const safeName = escapeHtml(name || '(no name)');
  const safeEmail = escapeHtml(email);
  const subject = `Microstock Meta: new signup — ${name || email}`;
  const text = [
    'A new student signed up for Microstock Meta and is waiting for approval.',
    '',
    `Name:  ${name || '(no name)'}`,
    `Email: ${email}`,
    '',
    'Approve this student (one click, no login needed):',
    approveUrl,
    '',
    'Reject this signup (deletes the pending account):',
    rejectUrl,
    '',
    'These links expire in 7 days. You can also approve from the admin panel.',
  ].join('\n');
  const html = `
      <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#222">
        <h2 style="color:#6d28d9">New Microstock Meta signup</h2>
        <p>A new student signed up and is waiting for your approval.</p>
        <p><strong>Name:</strong> ${safeName}<br>
           <strong>Email:</strong> ${safeEmail}</p>
        <p style="margin:24px 0">
          <a href="${escapeHtml(approveUrl)}"
             style="background:#16a34a;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Approve student</a>
          &nbsp;&nbsp;
          <a href="${escapeHtml(rejectUrl)}"
             style="background:#dc2626;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">Reject</a>
        </p>
        <p style="color:#666;font-size:13px">These links expire in 7 days.
        You can also approve from the admin panel. If you do not know this
        person, click Reject or ignore this email.</p>
      </div>`;
  return { to, subject, text, html };
}

// Returns a mailer object { provider, sendSignupNotification } or null
// when email is not configured. `transport` (SMTP) and `fetchImpl`
// (Resend) can be injected in tests.
function createMailer(env = process.env, transport, fetchImpl) {
  const resendKey = env.RESEND_API_KEY && String(env.RESEND_API_KEY).trim();

  if (resendKey) {
    const from =
      (env.MAIL_FROM && String(env.MAIL_FROM).trim()) ||
      'Microstock Meta <onboarding@resend.dev>';
    const doFetch = fetchImpl || globalThis.fetch;

    async function sendSignupNotification(details) {
      const msg = buildSignupMessage(details);
      const res = await doFetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [msg.to],
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
        }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        let detail = '';
        try {
          const data = await res.json();
          detail = (data && (data.message || data.name)) || '';
        } catch {
          // Non-JSON error body; status alone is enough.
        }
        throw new Error(
          `Resend API error ${res.status}${detail ? `: ${detail}` : ''}`
        );
      }
    }

    return { provider: 'resend', sendSignupNotification };
  }

  const host = env.SMTP_HOST && String(env.SMTP_HOST).trim();
  const user = env.SMTP_USER && String(env.SMTP_USER).trim();
  const pass = env.SMTP_PASS && String(env.SMTP_PASS);
  if (!transport && (!host || !user || !pass)) return null;

  const port = Number(env.SMTP_PORT) || 587;
  const from = (env.MAIL_FROM && String(env.MAIL_FROM).trim()) || user;

  let transporter = transport || null;
  function getTransporter() {
    if (!transporter) {
      // Required lazily so the server still starts if the dependency is
      // missing and mail is not configured.
      const nodemailer = require('nodemailer');
      transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
    }
    return transporter;
  }

  async function sendSignupNotification(details) {
    const msg = buildSignupMessage(details);
    await getTransporter().sendMail({ from, ...msg });
  }

  return { provider: 'smtp', sendSignupNotification };
}

module.exports = { createMailer, escapeHtml };
