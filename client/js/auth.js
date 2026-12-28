import { api } from './api.js';
import { showToast, customPrompt } from './components/ui.js';
import { MotionKit } from './animations.js';
import {
  initCapacitorBridge,
  isNativeCapacitor,
  getApiBaseUrl,
  setApiBaseUrl
} from './capacitor-bridge.js';

document.addEventListener('DOMContentLoaded', async () => {
  initCapacitorBridge();

  if (isNativeCapacitor()) {
    const authCardEl = document.querySelector('.auth-card');
    if (authCardEl && !document.getElementById('btn-cap-server-cfg')) {
      const cfgBtn = document.createElement('button');
      cfgBtn.type = 'button';
      cfgBtn.id = 'btn-cap-server-cfg';
      cfgBtn.className = 'btn-link';
      cfgBtn.style.cssText = 'display:block; margin: 1rem auto 0; font-size: 0.78rem; color: var(--text-muted);';
      cfgBtn.innerHTML = '<i class="fa-solid fa-server"></i> Configure Server URL';
      cfgBtn.onclick = async () => {
        const nextUrl = await customPrompt('API Server URL (e.g. https://productive-x-theta.vercel.app/api):', getApiBaseUrl());
        if (nextUrl === null) return;
        setApiBaseUrl(nextUrl);
        showToast('Server URL updated');
      };
      authCardEl.appendChild(cfgBtn);
    }
  }
  if (api.token) {
    try {
      const profile = await api.getProfile({ redirectOn401: false });
      if (profile && profile.success) {
        window.location.href = 'app.html';
        return;
      }
    } catch (_) {
      api.setToken(null);
    }
  }

  const authCard = document.querySelector('.auth-card');
  if (authCard) MotionKit.pageTransition(authCard);

  const tabsContainer = document.getElementById('auth-tabs-container');
  const tabLogin = document.getElementById('tab-login');
  const tabRegister = document.getElementById('tab-register');

  const formLogin = document.getElementById('login-form');
  const formRegister = document.getElementById('register-form');
  const formVerifyOtp = document.getElementById('verify-otp-form');
  const btnBack = document.getElementById('btn-back-to-email');
  const btnResend = document.getElementById('btn-resend-otp');
  const otpEmailDisplay = document.getElementById('otp-email-display');
  const otpInput = document.getElementById('login-otp');

  document.querySelectorAll('[data-toggle-password]').forEach((toggleBtn) => {
    toggleBtn.addEventListener('click', () => {
      const targetId = toggleBtn.getAttribute('data-toggle-password');
      const input = document.getElementById(targetId);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggleBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      toggleBtn.innerHTML = show
        ? '<i class="fa-regular fa-eye-slash"></i>'
        : '<i class="fa-regular fa-eye"></i>';
    });
  });

  let currentEmail = '';
  let currentName = '';
  let currentPassword = '';
  let activeTab = 'login'; // 'login' or 'register'
  let resendTimer = null;

  const startResendCooldown = (seconds = 30) => {
    if (!btnResend) return;
    clearInterval(resendTimer);
    let remaining = seconds;
    btnResend.disabled = true;
    btnResend.textContent = `Resend Code (${remaining}s)`;

    resendTimer = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        clearInterval(resendTimer);
        btnResend.disabled = false;
        btnResend.textContent = 'Resend Code';
      } else {
        btnResend.textContent = `Resend Code (${remaining}s)`;
      }
    }, 1000);
  };

  const showTab = (tab) => {
    activeTab = tab;
    const targetForm = tab === 'login' ? formLogin : formRegister;
    if (tab === 'login') {
      tabLogin.classList.add('active');
      tabRegister.classList.remove('active');
      formLogin.classList.add('active');
      formRegister.classList.remove('active');
    } else {
      tabRegister.classList.add('active');
      tabLogin.classList.remove('active');
      formRegister.classList.add('active');
      formLogin.classList.remove('active');
    }
    formVerifyOtp.classList.remove('active');
    tabsContainer.style.display = 'flex';
    document.getElementById('login-error').textContent = '';
    document.getElementById('reg-error').textContent = '';
    document.getElementById('verify-error').textContent = '';
    if (otpInput) otpInput.value = '';
    MotionKit.pageTransition(targetForm);
  };

  tabLogin.addEventListener('click', () => showTab('login'));
  tabRegister.addEventListener('click', () => showTab('register'));

  btnBack.addEventListener('click', () => {
    clearInterval(resendTimer);
    showTab(activeTab);
  });

  // Common OTP Request Logic
  const handleOtpRequest = async (email, name, password, purpose, btnId, errorId) => {
    const errorDiv = document.getElementById(errorId);
    const btn = document.getElementById(btnId);
    const originalText = btn.innerHTML;

    errorDiv.textContent = '';
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Checking...';
    btn.disabled = true;

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const res = await api.sendOtp(normalizedEmail, purpose);
      if (res.success) {
        currentEmail = normalizedEmail;
        currentName = name;
        currentPassword = password;

        if (otpEmailDisplay) otpEmailDisplay.textContent = normalizedEmail;
        if (otpInput) otpInput.value = '';
        document.getElementById('verify-error').textContent = '';

        showToast('Verification code sent to your email!');

        tabsContainer.style.display = 'none';
        formLogin.classList.remove('active');
        formRegister.classList.remove('active');
        formVerifyOtp.classList.add('active');
        startResendCooldown(30);

        setTimeout(() => otpInput?.focus(), 100);
      }
    } catch (error) {
      errorDiv.textContent = error.message || 'Error sending verification code.';
      showToast(error.message || 'Error sending verification code.', 'error');
    } finally {
      btn.innerHTML = originalText;
      btn.disabled = false;
    }
  };

  // Password Login handler
  const handlePasswordLogin = async () => {
    const email = document.getElementById('login-email').value.trim().toLowerCase();
    const password = document.getElementById('login-password').value;
    const errorDiv = document.getElementById('login-error');
    const btn = document.getElementById('btn-login-password');

    if (!email || !password) {
      errorDiv.textContent = 'Please enter email and password.';
      return;
    }

    const originalText = btn.innerHTML;
    errorDiv.textContent = '';
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Logging in...';
    btn.disabled = true;

    try {
      const res = await api.loginWithPassword(email, password);
      if (res.success) {
        api.setToken(res.token);
        showToast('Login successful!');
        window.location.href = 'app.html';
      }
    } catch (error) {
      errorDiv.textContent = error.message || 'Invalid credentials.';
      showToast(error.message || 'Invalid credentials.', 'error');
    } finally {
      btn.innerHTML = originalText;
      btn.disabled = false;
    }
  };

  document.getElementById('btn-login-password').addEventListener('click', handlePasswordLogin);

  // Pressing Enter inside password field runs password login rather than OTP login
  document.getElementById('login-password').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.value.trim().length > 0) {
      e.preventDefault();
      handlePasswordLogin();
    }
  });

  // Login Request (OTP)
  formLogin.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = document.getElementById('login-email').value.trim();
    if (!email) {
      document.getElementById('login-error').textContent = 'Please enter your email address.';
      return;
    }
    handleOtpRequest(email, '', '', 'login', 'btn-login-request', 'login-error');
  });

  // Register Request
  formRegister.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('reg-name').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const errorDiv = document.getElementById('reg-error');

    if (!name) {
      errorDiv.textContent = 'Please enter your full name.';
      return;
    }
    if (password.length < 6) {
      errorDiv.textContent = 'Password must be at least 6 characters.';
      return;
    }

    handleOtpRequest(email, name, password, 'register', 'btn-reg-request', 'reg-error');
  });

  // Resend OTP
  if (btnResend) {
    btnResend.addEventListener('click', async () => {
      if (!currentEmail) return;
      const errorDiv = document.getElementById('verify-error');
      errorDiv.textContent = '';
      btnResend.disabled = true;
      btnResend.textContent = 'Sending...';
      try {
        const res = await api.sendOtp(currentEmail, activeTab);
        if (res.success) {
          showToast('New code sent to your email!');
          startResendCooldown(30);
        }
      } catch (error) {
        errorDiv.textContent = error.message || 'Unable to resend code.';
        showToast(error.message || 'Unable to resend code.', 'error');
        btnResend.disabled = false;
        btnResend.textContent = 'Resend Code';
      }
    });
  }

  // Step 2: Verify OTP
  formVerifyOtp.addEventListener('submit', async (e) => {
    e.preventDefault();
    const otp = (otpInput?.value || '').trim();
    const errorDiv = document.getElementById('verify-error');
    const btn = document.getElementById('btn-verify-otp');

    if (!otp) {
      errorDiv.textContent = 'Please enter the 6-digit verification code.';
      return;
    }

    errorDiv.textContent = '';
    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Verifying...';
    btn.disabled = true;

    try {
      const res = await api.verifyOtp(currentEmail, otp, currentName, currentPassword, activeTab);
      if (res.success) {
        clearInterval(resendTimer);
        api.setToken(res.token);
        showToast('Login successful!');

        btn.innerHTML = '<i class="fa-solid fa-check"></i> Success!';
        btn.classList.add('btn-success');

        setTimeout(() => { window.location.href = 'app.html'; }, 700);
      }
    } catch (error) {
      errorDiv.textContent = error.message || 'Invalid or expired code.';
      showToast(error.message || 'Invalid or expired code.', 'error');

      btn.innerHTML = '<i class="fa-solid fa-shield-check"></i> Verify & Continue';
      btn.disabled = false;
    }
  });
});
