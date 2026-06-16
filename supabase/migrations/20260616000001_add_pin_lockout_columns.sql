-- Migration: Add PIN lockout tracking columns to users table
-- Required by: verify-pin edge function
-- Date: June 16, 2026

-- Add columns for PIN attempt tracking (if they don't already exist)
DO $$
BEGIN
  -- pin_hash: stores SHA256 hash of 4-digit PIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
    AND table_name = 'users' 
    AND column_name = 'pin_hash'
  ) THEN
    ALTER TABLE public.users ADD COLUMN pin_hash text DEFAULT NULL;
  END IF;

  -- failed_pin_attempts: tracks consecutive failed PIN entries
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
    AND table_name = 'users' 
    AND column_name = 'failed_pin_attempts'
  ) THEN
    ALTER TABLE public.users ADD COLUMN failed_pin_attempts integer DEFAULT 0;
  END IF;

  -- pin_locked_until: timestamp when lockout expires (NULL = not locked)
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns 
    WHERE table_schema = 'public' 
    AND table_name = 'users' 
    AND column_name = 'pin_locked_until'
  ) THEN
    ALTER TABLE public.users ADD COLUMN pin_locked_until timestamptz DEFAULT NULL;
  END IF;
END $$;

-- Add index for lockout queries
CREATE INDEX IF NOT EXISTS idx_users_pin_locked_until 
  ON public.users (pin_locked_until) 
  WHERE pin_locked_until IS NOT NULL;

-- Comments for documentation
COMMENT ON COLUMN public.users.pin_hash IS 'SHA256 hash of user 4-digit PIN. Never store plain text.';
COMMENT ON COLUMN public.users.failed_pin_attempts IS 'Consecutive failed PIN attempts. Reset on success. Lockout at 3.';
COMMENT ON COLUMN public.users.pin_locked_until IS 'Timestamp when PIN lockout expires. NULL = not locked.';
