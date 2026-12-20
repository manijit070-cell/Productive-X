const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const {
  normalizeEmail,
  isValidEmailSyntax,
  validateEmailDeliverability
} = require('../utils/emailValidator');

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

test('normalizeEmail trims and lowercases', () => {
  assert.equal(normalizeEmail('  User.Name+Tag@Gmail.COM '), 'user.name+tag@gmail.com');
  assert.equal(normalizeEmail(null), '');
});

test('isValidEmailSyntax validates modern emails and rejects malformed ones', () => {
  assert.equal(isValidEmailSyntax('user@gmail.com'), true);
  assert.equal(isValidEmailSyntax('user.name+work@sub.domain.co.uk'), true);
  assert.equal(isValidEmailSyntax('bad email@gmail.com'), false);
  assert.equal(isValidEmailSyntax('user..name@gmail.com'), false);
  assert.equal(isValidEmailSyntax('.user@gmail.com'), false);
  assert.equal(isValidEmailSyntax('user@localhost'), false);
  assert.equal(isValidEmailSyntax('user@domain.1'), false);
});

test('validateEmailDeliverability blocks disposable domains', async () => {
  const res = await validateEmailDeliverability('test@mailinator.com', {
    resolveMx: async () => [{ exchange: 'mx.mailinator.com', priority: 10 }],
    verifySmtp: async () => ({ status: 'valid' })
  });
  assert.equal(res.valid, false);
  assert.match(res.message, /Disposable or temporary/i);
});

test('validateEmailDeliverability blocks domains without MX records', async () => {
  const res = await validateEmailDeliverability('someone@nonexistent-domain-xyz-999.com', {
    resolveMx: async () => {
      const err = new Error('queryMx ENOTFOUND');
      err.code = 'ENOTFOUND';
      throw err;
    }
  });
  assert.equal(res.valid, false);
  assert.match(res.message, /does not exist|cannot receive/i);
});

test('validateEmailDeliverability rejects non-existent mailbox when SMTP returns 550 5.1.1', async () => {
  const res = await validateEmailDeliverability('random_nonexistent_xyz@gmail.com', {
    resolveMx: async () => [{ exchange: 'gmail-smtp-in.l.google.com', priority: 5 }],
    verifySmtp: async () => ({
      status: 'invalid',
      reason: 'This email address does not exist or cannot receive emails'
    })
  });
  assert.equal(res.valid, false);
  assert.match(res.message, /does not exist/i);
});

test('validateEmailDeliverability allows valid domain when SMTP is inconclusive (port 25 blocked)', async () => {
  const res = await validateEmailDeliverability('RealUser@gmail.com', {
    resolveMx: async () => [{ exchange: 'gmail-smtp-in.l.google.com', priority: 5 }],
    verifySmtp: async () => ({ status: 'inconclusive' })
  });
  assert.equal(res.valid, true);
  assert.equal(res.email, 'realuser@gmail.com');
});

test('authController enforces account availability for login vs register OTP and brute-force limits', async () => {
  process.env.JWT_SECRET = 'test-secret-key';
  process.env.NODE_ENV = 'test';
  delete process.env.EMAIL_USER;
  delete process.env.EMAIL_PASS;

  const users = new Map();
  let otps = [];

  const mockUserModel = {
    async findOne({ email }) {
      const found = users.get(email) || null;
      return {
        ...found,
        select() { return found; }
      };
    },
    async create(data) {
      const doc = {
        _id: 'user_' + (users.size + 1),
        name: data.name,
        email: data.email.toLowerCase(),
        password: data.password,
        createdAt: new Date(),
        async matchPassword(pw) { return pw === this.password; }
      };
      users.set(doc.email, doc);
      return doc;
    }
  };
  // Fix findOne returning null cleanly when not found
  mockUserModel.findOne = ({ email }) => {
    const found = users.get(email) || null;
    const promise = Promise.resolve(found);
    promise.select = () => Promise.resolve(found);
    return promise;
  };

  const mockOtpModel = {
    async deleteMany({ email }) {
      otps = otps.filter(o => o.email !== email);
    },
    async create(data) {
      const doc = {
        _id: String(otps.length + 1),
        email: data.email,
        otp: data.otp,
        purpose: data.purpose,
        attempts: 0,
        createdAt: new Date(),
        async save() { return this; }
      };
      otps.push(doc);
      return doc;
    },
    findOne({ email }) {
      return {
        sort() {
          const matching = otps.filter(o => o.email === email);
          return Promise.resolve(matching.length ? matching[matching.length - 1] : null);
        }
      };
    }
  };

  const mockEmailValidator = {
    normalizeEmail,
    isValidEmailSyntax,
    validateEmailDeliverability: async (raw) => {
      const email = normalizeEmail(raw);
      if (!isValidEmailSyntax(email)) return { valid: false, email, message: 'Invalid email' };
      if (email.endsWith('@mailinator.com')) return { valid: false, email, message: 'Disposable email blocked' };
      return { valid: true, email, smtpVerified: true };
    }
  };

  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === '../models/User') return mockUserModel;
    if (request === '../models/Otp') return mockOtpModel;
    if (request === '../utils/emailValidator') return mockEmailValidator;
    return originalLoad.apply(this, arguments);
  };

  let authController;
  try {
    delete require.cache[require.resolve('../controllers/authController')];
    authController = require('../controllers/authController');
  } finally {
    Module._load = originalLoad;
  }

  // 1. Random unregistered gmail CANNOT trigger login OTP
  {
    const req = { body: { email: 'randomfake999@gmail.com', purpose: 'login' } };
    const res = createMockRes();
    await authController.sendOtp(req, res);
    assert.equal(res.statusCode, 404);
    assert.equal(res.body.success, false);
    assert.match(res.body.message, /No account found/i);
    assert.equal(otps.length, 0);
  }

  // 2. Disposable email CANNOT trigger register OTP
  {
    const req = { body: { email: 'throwaway@mailinator.com', purpose: 'register' } };
    const res = createMockRes();
    await authController.sendOtp(req, res);
    assert.equal(res.statusCode, 400);
    assert.equal(otps.length, 0);
  }

  // 3. Valid new email CAN trigger register OTP
  {
    const req = { body: { email: 'Alice@Gmail.com', purpose: 'register' } };
    const res = createMockRes();
    await authController.sendOtp(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(otps.length, 1);
    assert.equal(otps[0].email, 'alice@gmail.com');
    assert.equal(otps[0].purpose, 'register');
  }

  // 4. Cooldown blocks immediate re-send
  {
    const req = { body: { email: 'alice@gmail.com', purpose: 'register' } };
    const res = createMockRes();
    await authController.sendOtp(req, res);
    assert.equal(res.statusCode, 429);
  }

  // 5. Wrong OTP attempts lock out after 5 tries
  {
    for (let i = 1; i <= 4; i++) {
      const req = { body: { email: 'alice@gmail.com', otp: '000000' } };
      const res = createMockRes();
      await authController.verifyOtp(req, res);
      assert.equal(res.statusCode, 400);
    }
    const req5 = { body: { email: 'alice@gmail.com', otp: '000000' } };
    const res5 = createMockRes();
    await authController.verifyOtp(req5, res5);
    assert.equal(res5.statusCode, 429);
    assert.equal(otps.length, 0);
  }

  // 6. Fresh register OTP + verifyOtp creates user
  {
    await mockOtpModel.create({ email: 'alice@gmail.com', otp: '123456', purpose: 'register' });
    const req = { body: { email: 'Alice@Gmail.com', otp: '123456', name: 'Alice', password: 'password123' } };
    const res = createMockRes();
    await authController.verifyOtp(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.email, 'alice@gmail.com');
    assert.ok(res.body.token);
    assert.ok(users.has('alice@gmail.com'));
  }

  // 7. Register OTP for already-existing email is rejected
  {
    const req = { body: { email: 'alice@gmail.com', purpose: 'register' } };
    const res = createMockRes();
    await authController.sendOtp(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /already exists/i);
  }

  // 8. Login OTP for existing user succeeds
  {
    otps = [];
    const req = { body: { email: 'ALICE@gmail.com', purpose: 'login' } };
    const res = createMockRes();
    await authController.sendOtp(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(otps.length, 1);
    assert.equal(otps[0].purpose, 'login');
  }

  // 9. Explicit 5-minute OTP expiry check rejects stale OTPs before DB TTL sweep
  {
    otps = [{
      _id: 'stale_1',
      email: 'alice@gmail.com',
      otp: '999999',
      purpose: 'login',
      attempts: 0,
      createdAt: new Date(Date.now() - 6 * 60 * 1000)
    }];
    const req = { body: { email: 'alice@gmail.com', otp: '999999', purpose: 'login' } };
    const res = createMockRes();
    await authController.verifyOtp(req, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.message, /expired/i);
    assert.equal(otps.length, 0);
  }

  // 10. Missing req.body returns 400 instead of TypeError 500
  {
    const req = {};
    const res = createMockRes();
    await authController.loginUser(req, res);
    assert.equal(res.statusCode, 400);
  }
});

test('server.js imports cleanly without GEMINI_API_KEY or MONGO_URI', () => {
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.MONGO_URI;
  const app = require('../server');
  assert.equal(typeof app, 'function');
});

test('server handles static root, malformed JSON, and Express 5 NoSQL sanitization without crashing', async () => {
  const http = require('node:http');
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  delete process.env.GROQ_API_KEY;
  delete process.env.MONGO_URI;
  const app = require('../server');

  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  const { port } = server.address();

  try {
    // 1. Root serves index.html
    const rootRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(rootRes.status, 200);
    const html = await rootRes.text();
    assert.match(html, /Productive-?X/i);

    // 2. Malformed JSON returns JSON 400 instead of HTML stack trace
    const badJsonRes = await fetch(`http://127.0.0.1:${port}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"bad": '
    });
    assert.equal(badJsonRes.status, 400);
    const badJsonBody = await badJsonRes.json();
    assert.equal(badJsonBody.success, false);

    // 3. Query string with $gt does not throw Express 5 req.query TypeError
    const queryRes = await fetch(`http://127.0.0.1:${port}/api/unknown?email[$ne]=x`);
    const queryBody = await queryRes.json();
    assert.equal(queryBody.success, false);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
