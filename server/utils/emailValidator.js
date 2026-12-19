const dns = require('dns').promises;
const net = require('net');

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com', 'tempmail.com', 'temp-mail.org', '10minutemail.com',
  '10minutemail.net', 'guerrillamail.com', 'guerrillamail.info', 'guerrillamail.net',
  'guerrillamail.org', 'sharklasers.com', 'grr.la', 'yopmail.com', 'yopmail.fr',
  'trashmail.com', 'trashmail.net', 'throwawaymail.com', 'fakeinbox.com',
  'getnada.com', 'nada.email', 'dispostable.com', 'maildrop.cc', 'mintemail.com',
  'mytemp.email', 'mohmal.com', 'emailondeck.com', 'burnermail.io', 'mailnesia.com',
  'tempr.email', 'discard.email', 'dropmail.me', 'tempail.com', 'emailfake.com',
  'generator.email', 'inboxkitten.com', 'spamgourmet.com', 'mailcatch.com',
  'example.com', 'example.org', 'example.net', 'test.com', 'invalid.com', 'localhost'
]);

const MAILBOX_NOT_FOUND_RE = /(5\.1\.1|does not exist|no such user|user unknown|unknown user|recipient address rejected|mailbox unavailable|mailbox not found|no mailbox|invalid recipient|address rejected|account.*disabled|account.*inactive)/i;

/**
 * Normalize an email string by trimming whitespace and lowercasing.
 */
function normalizeEmail(email) {
  if (typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

/**
 * Strict syntax validation for email addresses.
 */
function isValidEmailSyntax(email) {
  if (!email || typeof email !== 'string') return false;
  if (email.length > 254) return false;

  const parts = email.split('@');
  if (parts.length !== 2) return false;

  const [local, domain] = parts;
  if (!local || !domain || local.length > 64 || domain.length > 253) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;

  const localRegex = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
  if (!localRegex.test(local)) return false;

  const domainLabels = domain.split('.');
  if (domainLabels.length < 2) return false;

  const labelRegex = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
  if (!domainLabels.every(label => labelRegex.test(label))) return false;

  const tld = domainLabels[domainLabels.length - 1];
  if (!/^[a-z]{2,24}$/i.test(tld)) return false;

  return true;
}

function withTimeout(promise, ms, timeoutMessage) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

/**
 * Resolve and sort MX records for a domain.
 */
async function defaultResolveMx(domain, timeoutMs = 3000) {
  const records = await withTimeout(
    dns.resolveMx(domain),
    timeoutMs,
    'DNS MX lookup timed out'
  );
  return (records || [])
    .filter(r => r && r.exchange && r.exchange.trim() !== '' && r.exchange !== '.')
    .sort((a, b) => a.priority - b.priority);
}

/**
 * Best-effort SMTP RCPT TO mailbox check on port 25.
 * Returns { status: 'valid' | 'invalid' | 'inconclusive', reason?: string }.
 * Never blocks legitimate emails if port 25 is firewalled or times out.
 */
function defaultVerifySmtp(email, mxHost, timeoutMs = 3000) {
  return new Promise((resolve) => {
    let settled = false;
    let step = 'greeting';
    let buffer = '';

    const socket = net.createConnection({ host: mxHost, port: 25 });

    const finish = (result) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    };

    const timer = setTimeout(() => {
      finish({ status: 'inconclusive' });
    }, timeoutMs);

    const done = (result) => {
      clearTimeout(timer);
      finish(result);
    };

    socket.on('error', () => done({ status: 'inconclusive' }));
    socket.on('close', () => done({ status: 'inconclusive' }));

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line || /^\d{3}-/.test(line)) continue; // Wait for final multiline SMTP response
        const match = line.match(/^(\d{3})\s?(.*)$/);
        if (!match) continue;

        const code = parseInt(match[1], 10);
        const message = match[2] || '';

        if (step === 'greeting') {
          if (code === 220) {
            step = 'ehlo';
            socket.write('EHLO productivex.app\r\n');
          } else {
            done({ status: 'inconclusive' });
          }
        } else if (step === 'ehlo') {
          if (code === 250) {
            step = 'mail_from';
            socket.write('MAIL FROM:<noreply@productivex.app>\r\n');
          } else if (code === 500 || code === 502) {
            step = 'helo';
            socket.write('HELO productivex.app\r\n');
          } else {
            done({ status: 'inconclusive' });
          }
        } else if (step === 'helo') {
          if (code === 250) {
            step = 'mail_from';
            socket.write('MAIL FROM:<noreply@productivex.app>\r\n');
          } else {
            done({ status: 'inconclusive' });
          }
        } else if (step === 'mail_from') {
          if (code === 250) {
            step = 'rcpt_to';
            socket.write(`RCPT TO:<${email}>\r\n`);
          } else {
            done({ status: 'inconclusive' });
          }
        } else if (step === 'rcpt_to') {
          try { socket.write('QUIT\r\n'); } catch (_) {}
          if (code === 250 || code === 251) {
            done({ status: 'valid' });
          } else if (code >= 500 && MAILBOX_NOT_FOUND_RE.test(message)) {
            done({
              status: 'invalid',
              reason: 'This email address does not exist or cannot receive emails'
            });
          } else {
            done({ status: 'inconclusive' });
          }
        }
      }
    });
  });
}

/**
 * Validates that an email has valid syntax, is not from a disposable domain,
 * has valid DNS MX records, and passes best-effort SMTP mailbox verification.
 */
async function validateEmailDeliverability(rawEmail, deps = {}) {
  const email = normalizeEmail(rawEmail);

  if (!isValidEmailSyntax(email)) {
    return { valid: false, email, message: 'Please provide a valid email address' };
  }

  const domain = email.split('@')[1];
  if (DISPOSABLE_DOMAINS.has(domain)) {
    return {
      valid: false,
      email,
      message: 'Disposable or temporary email addresses are not allowed'
    };
  }

  const resolveMx = deps.resolveMx || defaultResolveMx;
  let mxRecords;
  try {
    mxRecords = await resolveMx(domain);
  } catch (err) {
    if (err && (err.code === 'ENOTFOUND' || err.code === 'ENODATA' || err.code === 'ENAMETOOLONG')) {
      return {
        valid: false,
        email,
        message: 'Email domain does not exist or cannot receive mail'
      };
    }
    return {
      valid: false,
      email,
      message: 'Unable to verify email domain. Please check your email address'
    };
  }

  if (!mxRecords || mxRecords.length === 0) {
    return {
      valid: false,
      email,
      message: 'Email domain cannot receive emails (no mail servers found)'
    };
  }

  const verifySmtp = deps.verifySmtp || defaultVerifySmtp;
  try {
    const smtpResult = await verifySmtp(email, mxRecords[0].exchange);
    if (smtpResult && smtpResult.status === 'invalid') {
      return {
        valid: false,
        email,
        smtpVerified: false,
        message: smtpResult.reason || 'This email address does not exist'
      };
    }
    return {
      valid: true,
      email,
      smtpVerified: smtpResult ? smtpResult.status === 'valid' : null
    };
  } catch (_) {
    return { valid: true, email, smtpVerified: null };
  }
}

module.exports = {
  DISPOSABLE_DOMAINS,
  normalizeEmail,
  isValidEmailSyntax,
  validateEmailDeliverability
};
