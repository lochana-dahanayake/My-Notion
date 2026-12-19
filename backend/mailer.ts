import nodemailer, { type Transporter } from 'nodemailer';

// ---------------------------------------------------------------------------
// Outgoing email (password reset links).
//
// Configure with SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and MAIL_FROM.
// Without them, emails cannot be sent: on a local machine the reset link is
// printed to the server console instead, so the flow can still be tested.
// ---------------------------------------------------------------------------

let transporter: Transporter | null = null;

function smtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

function getTransporter() {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT) || 465;
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

/** True on a hosting platform (Render, Vercel, ...), false on a developer machine. */
function isHosted() {
  return Boolean(process.env.RENDER || process.env.VERCEL || process.env.MAIL_REQUIRE_SMTP === 'true');
}

/**
 * Whether password reset can work here: real email is set up, or this is a
 * local machine where the link is printed to the console.
 */
export function passwordResetAvailable() {
  return smtpConfigured() || !isHosted();
}

/** The address of the web app, used to build links in emails. */
export function appUrl() {
  const fromEnv = process.env.APP_URL?.trim().replace(/\/$/, '');
  if (fromEnv) return fromEnv;
  return isHosted() ? 'https://my-notion-pearl.vercel.app' : 'http://localhost:5173';
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export async function sendPasswordResetEmail(to: string, link: string) {
  if (!smtpConfigured()) {
    console.log(`\n🔐 Password reset link for ${to} (email is not configured, so it was not sent):\n   ${link}\n`);
    return;
  }

  const from = process.env.MAIL_FROM?.trim() || `My-Notion <${process.env.SMTP_USER}>`;
  const safeLink = escapeHtml(link);

  await getTransporter().sendMail({
    from,
    to,
    subject: 'Reset your My-Notion password',
    text: [
      'Someone asked to reset the password for your My-Notion account.',
      '',
      `Open this link to choose a new password (it expires in 1 hour):`,
      link,
      '',
      "If you didn't ask for this, you can ignore this email. Your password won't change.",
    ].join('\n'),
    html: `
      <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#111">
        <h2 style="margin:0 0 12px">Reset your password</h2>
        <p style="margin:0 0 16px;line-height:1.5">Someone asked to reset the password for your My-Notion account. Click the button to choose a new one. The link expires in 1 hour.</p>
        <p style="margin:0 0 20px"><a href="${safeLink}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;padding:10px 18px;border-radius:999px;font-weight:600">Choose a new password</a></p>
        <p style="margin:0 0 8px;font-size:13px;color:#555;line-height:1.5">Or paste this link into your browser:<br><span style="word-break:break-all">${safeLink}</span></p>
        <p style="margin:16px 0 0;font-size:13px;color:#555">If you didn't ask for this, ignore this email. Your password won't change.</p>
      </div>`,
  });
}
