// Optional email notifications. With no SMTP settings every call is a no-op.
import nodemailer from 'nodemailer';

const oneLine = s => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();

export function createMailer(config, transport = null) {
  const t = transport || (config.smtp && nodemailer.createTransport({
    host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined
  }));
  const from = config.smtp && config.smtp.from;
  return {
    enabled: !!t,
    async notifyInquiry(q, site) {
      const to = config.notifyEmail || (site && site.email);
      if (!t || !to) return { sent: false, reason: t ? 'no recipient' : 'disabled' };
      const label = key => (key && site ? [...(site.rates || []), ...(site.usage || []), ...(site.travel || [])].find(x => x.key === key)?.label : null) || key || '-';
      const lines = [
        `Reference: ${q.reference}`, `Name: ${q.name}`, `Email: ${q.email}`, q.phone ? `Phone: ${q.phone}` : null,
        `Shoot: ${label(q.shoot_type)}`, `Date: ${q.event_date}`, q.alt_date ? `Backup date: ${q.alt_date}` : null,
        `Location: ${q.location}`, `Hours: ${q.hours}; images: ${q.images}`, `Usage: ${label(q.usage)}`, `Travel: ${label(q.travel)}`,
        q.budget ? `Budget: ${q.budget}` : null, '', q.message, '', 'Reply to this email to answer the client. Change the status in the Studio.'
      ].filter(x => x !== null);
      await t.sendMail({
        from: from || to, to, replyTo: { name: oneLine(q.name), address: q.email },
        subject: oneLine(`New enquiry: ${q.name}, ${label(q.shoot_type)}, ${q.event_date}`).slice(0, 180),
        text: lines.join('\n')
      });
      return { sent: true };
    }
  };
}
