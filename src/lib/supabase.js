import { createClient } from '@supabase/supabase-js';
import { localSupabase } from './localSupabase';

export const isLocalMode = import.meta.env.VITE_LOCAL_MODE === 'true';

export const supabase = isLocalMode
  ? localSupabase
  : (() => {
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

      if (!supabaseUrl || !supabaseAnonKey) {
        throw new Error(
          'Missing Supabase environment variables. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
        );
      }

      return createClient(supabaseUrl, supabaseAnonKey);
    })();
