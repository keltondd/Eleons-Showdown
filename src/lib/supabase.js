import { createClient } from "@supabase/supabase-js";

// Browser credentials are intentionally public. Database access is protected by RLS.
// Never put a Supabase service-role or secret key in the client bundle.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "https://ezowwcxltpdeutgoziys.supabase.co";
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_Z5HpUkEbTD6r0Q5-CubRpA_Ufm-yoIC";

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});
