/**
 * Error Suite Controller (HTTP 400-404)
 * Handles dynamic error presentation, history navigation, and theme persistence.
 */

(function() {
  'use strict';

  const STORAGE_KEY_THEME = 'md_editor_theme';

  const ERROR_MAP = {
    '400': {
      title: 'Bad Request',
      desc: 'The server could not understand your request due to malformed syntax, invalid parameters, or an invalid request format.'
    },
    '401': {
      title: 'Unauthorized',
      desc: 'Access to this resource requires valid authentication credentials. Please authenticate to continue.'
    },
    '402': {
      title: 'Payment Required',
      desc: 'This resource is reserved for authorized subscriptions or transactions.'
    },
    '403': {
      title: 'Forbidden',
      desc: 'You do not have permission to view or access this resource on the server.'
    },
    '404': {
      title: 'Page Not Found',
      desc: 'The requested resource or document could not be located on this server. It might have been moved, renamed, or is temporarily unavailable.'
    }
  };

  function initError() {
    const params = new URLSearchParams(window.location.search);
    let code = params.get('code') || params.get('status');

    if (!code) {
      const pathMatch = window.location.pathname.match(/40[0-4]/);
      if (pathMatch) code = pathMatch[0];
    }

    if (!code || !ERROR_MAP[code]) {
      code = '404';
    }

    const info = ERROR_MAP[code];
    const codeEl = document.getElementById('error-code');
    const titleEl = document.getElementById('error-title');
    const descEl = document.getElementById('error-desc');
    const pageTitleEl = document.getElementById('page-title');

    if (codeEl) codeEl.textContent = code;
    if (titleEl) titleEl.textContent = info.title;
    if (descEl) descEl.textContent = info.desc;
    if (pageTitleEl) pageTitleEl.textContent = `${code} — ${info.title} | novaMD`;
  }

  function initTheme() {
    const themeBtn = document.getElementById('theme-btn');
    const sunIcon = document.getElementById('theme-icon-sun');
    const moonIcon = document.getElementById('theme-icon-moon');
    const root = document.documentElement;

    function applyTheme(theme) {
      root.setAttribute('data-theme', theme);
      localStorage.setItem(STORAGE_KEY_THEME, theme);
      if (theme === 'dark') {
        if (sunIcon) sunIcon.classList.remove('hidden');
        if (moonIcon) moonIcon.classList.add('hidden');
      } else {
        if (sunIcon) sunIcon.classList.add('hidden');
        if (moonIcon) moonIcon.classList.remove('hidden');
      }
    }

    const savedTheme = localStorage.getItem(STORAGE_KEY_THEME);
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'));

    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const currentTheme = root.getAttribute('data-theme') || 'light';
        applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
      });
    }
  }

  function initNavigation() {
    const btnBack = document.getElementById('btn-back');
    if (btnBack) {
      btnBack.addEventListener('click', () => {
        if (window.history.length > 1) {
          window.history.back();
        } else {
          window.location.href = '/';
        }
      });
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initError();
    initTheme();
    initNavigation();
  });
})();
