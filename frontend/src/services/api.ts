import axios from 'axios';
import { getAppCheckTokenHeader, getFirebaseAuth } from '../lib/firebase';

const baseURL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ||
  (import.meta.env.VITE_API_URL as string | undefined) ||
  '/api';

const http = axios.create({ baseURL });

// Attach a fresh Firebase ID token, App Check token (when enabled), and active organization ID to every request.
http.interceptors.request.use(async (config) => {
  const user = getFirebaseAuth().currentUser;
  if (user) {
    config.headers.Authorization = `Bearer ${await user.getIdToken()}`;
  }
  const appCheckToken = await getAppCheckTokenHeader();
  if (appCheckToken) {
    config.headers['X-Firebase-AppCheck'] = appCheckToken;
  }
  const activeOrg = localStorage.getItem('synapse.activeOrg');
  if (activeOrg) {
    config.headers['x-org-id'] = activeOrg;
  }
  return config;
});

export function apiErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) return (err.response?.data as { message?: string })?.message ?? err.message;
  return err instanceof Error ? err.message : 'Unexpected error';
}

export async function apiRequest<T>(
  path: string,
  options?: { method?: string; body?: string },
): Promise<T> {
  const res = await http.request<T>({
    url: path,
    method: options?.method ?? 'GET',
    data: options?.body ? JSON.parse(options.body) : undefined,
  });
  return res.data;
}

export const api = http;
