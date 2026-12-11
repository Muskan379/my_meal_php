import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;
  if (!env.smtp.host || !env.smtp.user) return null;
  transporter = nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    auth: {
      user: env.smtp.user,
      pass: env.smtp.pass,
    },
  });
  return transporter;
}

export async function sendAuthEmail({ to, subject, text, html, devToken, devLink }) {
  const mailer = getTransporter();
  if (mailer) {
    try {
      await mailer.sendMail({
        from: env.smtp.from,
        to,
        subject,
        text,
        html,
      });
      return { delivered: true };
    } catch (err) {
      if (env.nodeEnv === 'production') throw err;
      console.warn(`[Stock. Go Mailer - SMTP Warning] ${err.message}. Falling back to dev preview.`);
    }
  }

  // Fallback for local/offline development when SMTP is not configured
  console.log(`[Stock. Go Mailer - Dev Mode] To: ${to} | Subject: ${subject}`);
  if (devLink) console.log(`[Stock. Go Mailer - Dev Link] ${devLink}`);

  return {
    delivered: false,
    ...(env.nodeEnv !== 'production' ? { devToken, devLink } : {}),
  };
}
