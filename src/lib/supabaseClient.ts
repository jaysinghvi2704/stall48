import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let clientPromise: Promise<SupabaseClient> | null = null;

export async function getSupabaseClient(): Promise<SupabaseClient> {
  if (!clientPromise) {
    clientPromise = (async () => {
      const res = await fetch('/api/public-config');
      if (!res.ok) {
        throw new Error('Unable to load Supabase public configuration.');
      }
      const cfg = (await res.json()) as {
        supabaseUrl?: string;
        supabaseAnonKey?: string;
      };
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
