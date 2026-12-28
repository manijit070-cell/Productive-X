import { getApiBaseUrl } from './capacitor-bridge.js';

class ApiService {
  constructor() {
    this.token = localStorage.getItem('token');
  }

  getHeaders() {
    const headers = {
      'Content-Type': 'application/json'
    };
    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }
    return headers;
  }

  setToken(token) {
    this.token = token;
    if (token) {
      localStorage.setItem('token', token);
    } else {
      localStorage.removeItem('token');
    }
  }

  async request(endpoint, method = 'GET', data = null, { redirectOn401 = true } = {}) {
    const options = {
      method,
      headers: this.getHeaders()
    };
    if (data !== null) {
      options.body = JSON.stringify(data);
    }

    const response = await fetch(`${getApiBaseUrl()}${endpoint}`, options);
    const contentType = response.headers.get('content-type') || '';
    let result = {};

    if (contentType.includes('application/json')) {
      result = await response.json();
    } else {
      const text = await response.text();
      result = { success: false, message: text || `Request failed (${response.status})` };
    }

    if (!response.ok) {
      if (response.status === 401 && redirectOn401 && !endpoint.startsWith('/auth/login')) {
        this.setToken(null);
        if (!window.location.pathname.endsWith('/index.html') && window.location.pathname !== '/') {
          window.location.href = 'index.html';
        }
      }
      throw new Error(result.message || 'Something went wrong');
    }

    return result;
  }

  // Auth
  loginWithPassword(email, password) {
    return this.request('/auth/login', 'POST', { email, password }, { redirectOn401: false });
  }
  sendOtp(email, purpose = 'login') {
    return this.request('/auth/send-otp', 'POST', { email, purpose }, { redirectOn401: false });
  }
  verifyOtp(email, otp, name, password, purpose = 'login') {
    return this.request('/auth/verify-otp', 'POST', { email, otp, name, password, purpose }, { redirectOn401: false });
  }
  getProfile(options = {}) {
    return this.request('/auth/profile', 'GET', null, options);
  }
  exportBackup() {
    return this.request('/auth/export');
  }
  deleteAccount() {
    return this.request('/auth/account', 'DELETE');
  }

  // Dashboard
  getDashboardSummary() { return this.request(`/dashboard/summary?tzOffset=${new Date().getTimezoneOffset()}`); }

  // Tasks
  getTasks() { return this.request('/tasks'); }
  createTask(task) { return this.request('/tasks', 'POST', task); }
  updateTask(id, task) { return this.request(`/tasks/${id}`, 'PUT', task); }
  deleteTask(id) { return this.request(`/tasks/${id}`, 'DELETE'); }

  // Expenses
  getExpenses() { return this.request('/expenses'); }
  createExpense(expense) { return this.request('/expenses', 'POST', expense); }
  deleteExpense(id) { return this.request(`/expenses/${id}`, 'DELETE'); }

  // Goals
  getGoals() { return this.request('/goals'); }
  createGoal(goal) { return this.request('/goals', 'POST', goal); }
  updateGoal(id, goal) { return this.request(`/goals/${id}`, 'PUT', goal); }
  deleteGoal(id) { return this.request(`/goals/${id}`, 'DELETE'); }

  // Habits
  getHabits() { return this.request('/habits'); }
  createHabit(habit) { return this.request('/habits', 'POST', habit); }
  updateHabit(id, habit) { return this.request(`/habits/${id}`, 'PUT', habit); }
  deleteHabit(id) { return this.request(`/habits/${id}`, 'DELETE'); }

  // Note Methods
  async getNotes() { return this.request('/notes'); }
  async addNote(noteData) { return this.request('/notes', 'POST', noteData); }
  async createNote(noteData) { return this.request('/notes', 'POST', noteData); }
  async updateNote(id, noteData) { return this.request(`/notes/${id}`, 'PUT', noteData); }
  async deleteNote(id) { return this.request(`/notes/${id}`, 'DELETE'); }

  // Fitness
  getFitnessProfile() { return this.request('/fitness/profile'); }
  saveFitnessProfile(data) { return this.request('/fitness/profile', 'POST', data); }
  generateFitnessPlan() { return this.request('/fitness/generate', 'POST'); }
  logFitnessData(data) { return this.request('/fitness/log', 'POST', { ...data, tzOffset: new Date().getTimezoneOffset() }); }
  editFitnessPlan(prompt) { return this.request('/fitness/edit', 'POST', { prompt }); }

  // Global AI
  sendAiCommand(command, history = [], extra = {}) {
    return this.request('/ai/command', 'POST', { command, history, tzOffset: new Date().getTimezoneOffset(), ...extra });
  }
  getAiVoices() {
    return this.request('/ai/voices', 'GET');
  }
  async synthesizeSpeech(text, language = null, voice = null) {
    const response = await fetch(`${getApiBaseUrl()}/ai/tts`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify({ text, language, voice })
    });
    if (!response.ok) {
      throw new Error(`TTS failed (${response.status})`);
    }
    return response.blob();
  }

  // Automations
  getAutomations() { return this.request('/automations'); }
  createAutomation(data) { return this.request('/automations', 'POST', data); }
  updateAutomation(id, data) { return this.request(`/automations/${id}`, 'PUT', data); }
  deleteAutomation(id) { return this.request(`/automations/${id}`, 'DELETE'); }
  runAutomation(id) { return this.request(`/automations/${id}/run`, 'POST'); }
  triggerAutomations(eventType, eventData = {}) {
    return this.request('/automations/trigger', 'POST', {
      eventType,
      eventData,
      tzOffset: new Date().getTimezoneOffset()
    });
  }

  // Settings
  getSettings() { return this.request('/settings'); }
  updateSettings(settings) { return this.request('/settings', 'PUT', settings); }
}

export const api = new ApiService();
