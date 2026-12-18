import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { fetchJson } from './apiClient.ts';

let clientPromise: Promise<SupabaseClient> | null = null;

export async function getSupabaseClient(): Promise<SupabaseClient> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const cfg = await fetchJson<{
        supabaseUrl?: string;
        supabaseAnonKey?: string;
      }>('/api/public-config');
      if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) {
        throw new Error('Supabase public credentials are not configured.');
      }
      return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
        },
        realtime: {
          params: {
            eventsPerSecond: 10,
          },
        },
      });
    })();
  }
  return clientPromise;
}
