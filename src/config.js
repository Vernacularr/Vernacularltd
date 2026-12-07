// true shows the full site. false shows the holding page on every route.
// A deploy can override this with VITE_SHOW_FULL_SITE=true or false.
const fromEnv = import.meta.env.VITE_SHOW_FULL_SITE
export const showFullSite = fromEnv === undefined ? false : fromEnv === 'true'

export const instagramDmUrl = 'https://ig.me/m/vernacularco'

// Team dashboard (/team) database. Both values are public by design: the database itself only
// lets in @vernacularltd.com Google accounts. Project: vernacular-website (Supabase org Vernacular).
export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://vsrgntdcrgnqpqsqcshi.supabase.co'
export const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_85URjRMOoTt8iTxVO0NRPg_uAeoJ3C5'
