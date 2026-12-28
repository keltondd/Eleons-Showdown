import { createClient } from "@supabase/supabase-js";

// These are public browser credentials. Row Level Security protects every table;
// never place a Supabase service-role or secret key in this file.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "https://kvvwucfuukrstdgzfabu.supabase.co";
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_o22lXjW0IzHgVuq1xOrf3g_KBeLyCvE";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});
