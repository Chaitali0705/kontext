// client/src/services/api.ts
import axios from 'axios';
import type { Context, GraphData, Metrics, SimilarDecision } from '../types';

export interface ContextAnswer {
  answer: string;
  relevantDecisions: Array<{ id: string; title: string; score: number }>;
  relevantFailures: Array<{ id: string; title: string; score: number }>;
  confidence: number;
}

export interface IngestionSource {
  id: string;
  source: 'github' | 'jira' | 'slack';
  externalKey: string;
  active: boolean;
  createdAt: string;
}

// Create the axios instance
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3001/api',
    headers: {
        'Content-Type': 'application/json',
    },
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('kontext_auth_token') || import.meta.env.VITE_AUTH_TOKEN;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Define the services
export const contextService = {
    getAll: async (): Promise<Context[]> => {
        const response = await api.get('/contexts');
        return response.data;
    },
    
    create: async (name: string, description: string, teamSize?: string): Promise<Context> => {
        const response = await api.post('/projects', { 
            name, 
            description, 
            teamSize
        });
        return response.data?.data ?? response.data;
    }
};

export const decisionService = {
  getSimilar: async (projectId: string, decisionId?: string): Promise<SimilarDecision[]> => {
    const response = await api.get('/decisions/similar', { params: { projectId, decisionId } });
    return response.data?.data ?? [];
  }
};

export const metricsService = {
  get: async (projectId: string): Promise<Metrics> => {
    const response = await api.get('/metrics', { params: { projectId } });
    return response.data?.data ?? response.data;
  },

  getProjectContext: async (projectId: string): Promise<any> => {
    const response = await api.get('/metrics/context/generate', { params: { projectId } });
    return response.data?.data ?? response.data;
  },

  getProjectInsights: async (projectId: string): Promise<any> => {
    const response = await api.get('/metrics/insights/generate', { params: { projectId } });
    return response.data?.data ?? response.data;
  }
};

export const graphService = {
  get: async (projectId: string): Promise<GraphData> => {
    const response = await api.get('/graph', { params: { projectId } });
    return response.data?.data ?? response.data;
  }
};

export const aiService = {
  ask: async (contextId: string, query: string): Promise<ContextAnswer> => {
    const response = await api.post('/ai/ask', { contextId, query });
    return response.data?.data ?? response.data;
  }
};

export const sourceService = {
  list: async (contextId: string): Promise<IngestionSource[]> => {
    const response = await api.get(`/contexts/${contextId}/sources`);
    return response.data?.data ?? response.data;
  },
  create: async (contextId: string, source: IngestionSource['source'], externalKey: string): Promise<IngestionSource> => {
    const response = await api.post(`/contexts/${contextId}/sources`, { source, externalKey });
    return response.data?.data ?? response.data;
  },
  setActive: async (contextId: string, sourceId: string, active: boolean): Promise<IngestionSource> => {
    const response = await api.patch(`/contexts/${contextId}/sources/${sourceId}`, { active });
    return response.data?.data ?? response.data;
  },
  remove: async (contextId: string, sourceId: string): Promise<void> => {
    await api.delete(`/contexts/${contextId}/sources/${sourceId}`);
  }
};

export const authService = {
  exchangeOidcToken: async (idToken: string): Promise<{ token: string; expiresIn: number }> => {
    const response = await api.post('/auth/exchange', { idToken });
    const data = response.data?.data ?? response.data;
    localStorage.setItem('kontext_auth_token', data.token);
    return data;
  },
  signOut: (): void => {
    localStorage.removeItem('kontext_auth_token');
  }
};

export const getApiErrorMessage = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { message?: string; error?: string } | undefined;
    if (data?.message) return data.message;
    if (data?.error) return data.error;
    if (!error.response) return 'Network error, retry';
    if (error.response.status === 409) return 'Project already exists';
    if (error.response.status === 400) return 'Project name is required';
    return 'Server error';
  }
  return 'Server error';
};
