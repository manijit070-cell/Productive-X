/**
 * Capacitor Native Bridge & Haptics Helper
 * Uses window.Capacitor.Plugins (injected by Capacitor native runtime)
 * so the frontend works cleanly in both browser ES modules and native apps.
 */

const DEFAULT_NATIVE_API_URL = 'https://productive-x-theta.vercel.app/api';
const API_BASE_STORAGE_KEY = 'px_api_base_url';

export function isNativeCapacitor() {
  return Boolean(
    typeof window !== 'undefined' &&
    window.Capacitor &&
    typeof window.Capacitor.isNativePlatform === 'function' &&
    window.Capacitor.isNativePlatform()
  );
}

export function getApiBaseUrl() {
  try {
    const custom = localStorage.getItem(API_BASE_STORAGE_KEY);
    if (custom && custom.trim()) {
      return custom.trim().replace(/\/+$/, '');
    }
  } catch (_) {}

  if (isNativeCapacitor()) {
    return DEFAULT_NATIVE_API_URL;
  }

  return '/api';
}

export function setApiBaseUrl(url) {
  try {
    const trimmed = (url || '').trim().replace(/\/+$/, '');
    if (!trimmed) {
      localStorage.removeItem(API_BASE_STORAGE_KEY);
    } else {
      localStorage.setItem(API_BASE_STORAGE_KEY, trimmed);
    }
  } catch (_) {}
}

export function getDefaultNativeApiUrl() {
  return DEFAULT_NATIVE_API_URL;
}

export async function triggerHaptic(style = 'light') {
  try {
    const haptics = window.Capacitor?.Plugins?.Haptics;
    if (haptics) {
      if (style === 'selection' && typeof haptics.selectionChanged === 'function') {
        await haptics.selectionChanged();
        return;
      }
      if (style === 'success' && typeof haptics.notification === 'function') {
        await haptics.notification({ type: 'SUCCESS' });
        return;
      }
      if (style === 'warning' && typeof haptics.notification === 'function') {
        await haptics.notification({ type: 'WARNING' });
        return;
      }
      if (typeof haptics.impact === 'function') {
        const impactMap = {
          light: 'LIGHT',
          medium: 'MEDIUM',
          heavy: 'HEAVY'
        };
        await haptics.impact({ style: impactMap[style] || 'LIGHT' });
        return;
      }
    }
  } catch (_) {}

  // Subtle mobile browser fallback when available
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function' && window.innerWidth <= 768) {
      navigator.vibrate(style === 'medium' || style === 'success' ? 14 : 7);
    }
  } catch (_) {}
}

export async function syncNativeStatusBar(theme) {
  if (!isNativeCapacitor()) return;
  try {
    const statusBar = window.Capacitor?.Plugins?.StatusBar;
    if (!statusBar) return;
    if (typeof statusBar.setOverlaysWebView === 'function') {
      await statusBar.setOverlaysWebView({ overlay: true }).catch(() => {});
    }
    if (typeof statusBar.setStyle === 'function') {
      await statusBar.setStyle({ style: theme === 'light' ? 'LIGHT' : 'DARK' });
    }
  } catch (_) {}
}

export function initCapacitorBridge({ onBackPress } = {}) {
  if (typeof document === 'undefined') return;

  if (isNativeCapacitor()) {
    document.body.classList.add('is-capacitor');
  }

  const currentTheme = document.documentElement.getAttribute('data-theme') || 'dark';
  syncNativeStatusBar(currentTheme);

  window.addEventListener('themeChanged', () => {
    const nextTheme = document.documentElement.getAttribute('data-theme') || 'dark';
    syncNativeStatusBar(nextTheme);
  });

  if (!isNativeCapacitor()) return;

  try {
    const splash = window.Capacitor?.Plugins?.SplashScreen;
    if (splash && typeof splash.hide === 'function') {
      setTimeout(() => splash.hide().catch(() => {}), 250);
    }
  } catch (_) {}

  try {
    const appPlugin = window.Capacitor?.Plugins?.App;
    if (appPlugin && typeof appPlugin.addListener === 'function' && !window._capBackListenerAttached) {
      window._capBackListenerAttached = true;
      appPlugin.addListener('backButton', ({ canGoBack }) => {
        if (typeof onBackPress === 'function') {
          const handled = onBackPress();
          if (handled) return;
        }
        if (canGoBack) {
          window.history.back();
        } else if (typeof appPlugin.minimizeApp === 'function') {
          appPlugin.minimizeApp();
        } else if (typeof appPlugin.exitApp === 'function') {
          appPlugin.exitApp();
        }
      });
    }
  } catch (_) {}
}
