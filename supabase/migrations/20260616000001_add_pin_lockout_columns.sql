-- Migration: Add PIN lockout tracking columns to users table
-- Required by: verify-pin edge function
-- Date: June 16, 2026

-- Add columns for PIN attempt tracking (if they don't already exist)
DO $$
BEGIN
  -- failed_pin_attempts: tracks consecutive failed PIN entries
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
    AND table_name = 'users' 
    AND column_name = 'failed_pin_attempts'
  ) THEN
    ALTER TABLE public.users ADD COLUMN failed_pin_attempts integer DEFAULT 0;
  END IF;

  -- locked_until: timestamp when lockout expires (NULL = not locked)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
    AND table_name = 'users' 
    AND column_name = 'locked_until'
  ) THEN
    ALTER TABLE public.users ADD COLUMN locked_until timestamptz DEFAULT NULL;
  END IF;

  -- last_login: tracks last successful login time
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
    AND table_name = 'users' 
    AND column_name = 'last_login'
  ) THEN
    ALTER TABLE public.users ADD COLUMN last_login timestamptz DEFAULT NULL;
  END IF;

  -- pin_hash: stores SHA256 hash of 4-digit PIN (may already exist)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
    AND table_name = 'users' 
    AND column_name = 'pin_hash'
  ) THEN
    ALTER TABLE public.users ADD COLUMN pin_hash text DEFAULT NULL;
  END IF;
END $$;

-- Add index for lockout queries
CREATE INDEX IF NOT EXISTS idx_users_locked_until 
  ON public.users (locked_until) 
  WHERE locked_until IS NOT NULL;

-- Comment on columns for documentation
COMMENT ON COLUMN public.users.failed_pin_attempts IS 'Consecutive failed PIN attempts. Reset on success. Lockout at 3.';
COMMENT ON COLUMN public.users.locked_until IS 'Timestamp when account lockout expires. NULL = not locked.';
COMMENT ON COLUMN public.users.last_login IS 'Last successful PIN/OTP login timestamp.';
COMMENT ON COLUMN public.users.pin_hash IS 'SHA256 hash of user 4-digit PIN. Never store plain text.';
