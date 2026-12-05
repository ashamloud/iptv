-- ═══════════════════════════════════════════════════════════════
-- BOKK TV — Schéma Base de Données Supabase (PostgreSQL + RLS)
-- Système d'inscription QR Code + Google Identity, Appareils TV,
-- Abonnements Free/Premium, Sessions & Sécurité Anti-Abus
-- ═══════════════════════════════════════════════════════════════

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. USERS : 1 seul compte BOKK TV par adresse Google (google_sub unique)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT 'Abonné BOKK TV',
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'banned')),
  suspicious_score INTEGER NOT NULL DEFAULT 0,
  last_ip TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_google_sub ON public.users (google_sub);
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users (email);
CREATE INDEX IF NOT EXISTS idx_users_status ON public.users (status);

-- 2. SUBSCRIPTIONS : Gestion des comptes Gratuit (Free) et Premium + limites configurables
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL UNIQUE REFERENCES public.users(id) ON DELETE CASCADE,
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'premium')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'cancelled')),
  max_devices INTEGER NOT NULL DEFAULT 1 CHECK (max_devices >= 1 AND max_devices <= 20),
  max_concurrent_streams INTEGER NOT NULL DEFAULT 1 CHECK (max_concurrent_streams >= 1 AND max_concurrent_streams <= 10),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_subscriptions_user_id ON public.subscriptions (user_id);
CREATE INDEX IF NOT EXISTS idx_subscriptions_plan_status ON public.subscriptions (plan, status);

-- 3. DEVICES : Télévisions et appareils associés à un compte
CREATE TABLE IF NOT EXISTS public.devices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_uid TEXT NOT NULL,
  device_name TEXT NOT NULL DEFAULT 'Smart TV',
  device_type TEXT NOT NULL DEFAULT 'tv' CHECK (device_type IN ('tv', 'mobile', 'web')),
  platform TEXT NOT NULL DEFAULT 'android',
  last_ip TEXT,
  revoked_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Un même appareil actif (non révoqué) ne peut être enregistré qu'une fois par compte
CREATE UNIQUE INDEX IF NOT EXISTS idx_devices_active_user_uid
  ON public.devices (user_id, device_uid)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_devices_user_active
  ON public.devices (user_id)
  WHERE revoked_at IS NULL;

-- 4. TV_ACTIVATION_CODES : Codes temporaires QR Code (usage unique, 5 min TTL)
CREATE TABLE IF NOT EXISTS public.tv_activation_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  poll_secret_hash TEXT NOT NULL,
  device_uid TEXT NOT NULL,
  device_name TEXT NOT NULL DEFAULT 'BOKK Smart TV',
  device_type TEXT NOT NULL DEFAULT 'tv' CHECK (device_type IN ('tv', 'mobile', 'web')),
  platform TEXT NOT NULL DEFAULT 'android-tv',
  ip_address TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'expired', 'locked')),
  attempts INTEGER NOT NULL DEFAULT 0,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  device_id UUID REFERENCES public.devices(id) ON DELETE SET NULL,
  issued_session_token TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tv_codes_code ON public.tv_activation_codes (code);
CREATE INDEX IF NOT EXISTS idx_tv_codes_expires_at ON public.tv_activation_codes (expires_at);

-- 5. SESSIONS : Jetons d'authentification hachés (SHA-256) & contrôle des lectures simultanées
CREATE TABLE IF NOT EXISTS public.sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_id UUID NOT NULL REFERENCES public.devices(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  ip_address TEXT,
  is_streaming BOOLEAN NOT NULL DEFAULT FALSE,
  stream_channel_id TEXT,
  stream_heartbeat_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON public.sessions (token_hash) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_user_active ON public.sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_streaming ON public.sessions (user_id, is_streaming) WHERE revoked_at IS NULL AND is_streaming = TRUE;

-- 6. PAYMENTS : Historique des paiements et renouvellements Wave / manuels
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'wave' CHECK (provider IN ('wave', 'manual', 'promo')),
  plan_code TEXT NOT NULL DEFAULT '1m' CHECK (plan_code IN ('free', '1m', '3m', '12m')),
  amount_fcfa INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'XOF',
  external_tx_id TEXT,
  payer_phone TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_payments_user_id ON public.payments (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status);

-- 7. RATE LIMITS & AUDIT SÉCURITÉ : Anti-spam, anti-bot et détection d'abus
CREATE TABLE IF NOT EXISTS public.auth_rate_limits (
  key_hash TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  hit_count INTEGER NOT NULL DEFAULT 1,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  blocked_until TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.security_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  ip_address TEXT,
  user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_security_events_created ON public.security_events (created_at DESC);

-- 8. SÉCURITÉ STRICTE (RLS) :
-- Aucune table accessible directement avec la clé publique anon.
-- Tout passe exclusivement par l'API backend sécurisée Vercel (service_role).
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tv_activation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.security_events ENABLE ROW LEVEL SECURITY;

