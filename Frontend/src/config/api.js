// Centralized API and Backend URL configuration
const rawBackendUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const BACKEND_URL = rawBackendUrl || (import.meta.env.DEV ? 'http://localhost:5000' : '');
export const API_BASE = BACKEND_URL ? `${BACKEND_URL}/api` : '/api';
