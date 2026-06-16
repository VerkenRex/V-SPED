# V-SPED Authentication System Setup Guide

## Overview

Complete authentication system for V-SPED supporting Phone OTP, PIN verification, and OAuth providers.

---

## Authentication Flow

```
User opens app → StarterPage
├── Phone OTP Path:
│   ├── Enter phone (+91 XXXXXXXXXX) → Send OTP
│   ├── Verify 6-digit OTP → Success
│   ├── Create 4-digit PIN (first time)
│   └── Enter PIN (returning) → Dashboard
├── Google OAuth Path:
│   └── Google sign-in → Auto-login → Dashboard
└── Apple OAuth Path:
    └── Apple sign-in → Auto-login → Dashboard
```

### Role-Based Routing (after auth)
- `parent` → Parent Dashboard
- `special_educator` → Educator Dashboard
- `school_admin` → School Admin Panel
- `school_teacher` → Teacher Dashboard
- `admin` → Admin Dashboard
- `manufacturer` → Manufacturer Portal

---

## Edge Functions

### 1. send-otp (DEPLOYED)
- **Status**: EXISTS - deployed 2 months ago
- **URL**: `https://fedpulmkxjqoaxlanqhg.supabase.co/functions/v1/send-otp`
- **Purpose**: Bridges Supabase to MSG91 for OTP SMS delivery
- **Input**: `{ "phone": "+91XXXXXXXXXX" }`
- **Output**: `{ "success": true/false, "message": "string" }`
- **Blocker**: MSG91 credentials not configured

### 2. verify-otp (TO BUILD)
- **Purpose**: Verify OTP code entered by user
- **Input**: `{ "phone": "+91XXXXXXXXXX", "otp_code": "123456" }`
- **Output**: `{ "success": true/false, "user_id": "uuid", "session_token": "jwt", "is_new_user": true/false }`
- **Logic**:
  1. Call MSG91 verify API with phone + OTP
  2. If valid, check if user exists in auth.users
  3. If new user, create account and public.users entry
  4. Return session token + new user flag (for PIN creation)

### 3. create-pin (TO BUILD)
- **Purpose**: Hash and store user's 4-digit PIN
- **Input**: `{ "pin": "1234" }` (requires auth header)
- **Output**: `{ "success": true/false, "message": "PIN created successfully" }`
- **Security**: SHA256 hash, never store plain text
- **Logic**:
  1. Validate PIN is exactly 4 digits
  2. Hash with SHA256
  3. Store in users.pin_hash
  4. Mark user as onboarded

### 4. verify-pin (TO BUILD)
- **Purpose**: Verify PIN on returning logins
- **Input**: `{ "pin": "1234" }` (requires auth header)
- **Output**: `{ "success": true/false, "session_token": "jwt", "role": "parent" }`
- **Security**: Track failed attempts, lockout after 3
- **Logic**:
  1. Hash input PIN with SHA256
  2. Compare with stored pin_hash
  3. If match: return session + role
  4. If fail: increment attempts, lockout if 3+

---

## MSG91 Configuration

### Credentials Needed
- **Template ID** - OTP message template
- **Auth Key** - API authentication
- **Sender ID** - SMS display name

### Where to Get
1. Go to https://control.msg91.com/
2. Navigate to SMS → Configure → Copy Auth Key
3. Go to Template section → Create OTP template → Get Template ID
4. Get approved Sender ID

### Set Supabase Secrets
```bash
supabase secrets set MSG91_AUTH_KEY="your_auth_key_here"
supabase secrets set MSG91_TEMPLATE_ID="your_template_id"
supabase secrets set MSG91_SENDER_ID="your_sender_id"
```

### OTP Template
```
Your V-SPED verification code is {{otp}}. Valid for 5 minutes. Do not share this code.
```

---

## OAuth Providers

### Google OAuth Setup
1. Google Cloud Console → Create/select project
2. Enable Google Sign-In API
3. Create OAuth 2.0 Client ID (Web application)
4. Add redirect URIs:
   - `https://fedpulmkxjqoaxlanqhg.supabase.co/auth/v1/callback`
   - `io.supabase.fedpulmkxjqoaxlanqhg://login-callback`
5. Copy Client ID + Client Secret
6. Add to Supabase Auth Providers → Google → Enable

### Apple OAuth Setup
1. Apple Developer Portal → Certificates, Identifiers & Profiles
2. Create Services ID: `com.vathsalya.vsped.auth`
3. Enable Sign in with Apple, add redirect URI
4. Create Private Key (.p8) for Sign in with Apple
5. Note: Service ID, Team ID, Key ID, Private Key content
6. Add to Supabase Auth Providers → Apple → Enable

---

## PIN Security

### Implementation
- PINs hashed with SHA256 before storage
- Stored in `users.pin_hash` column
- Never stored in plain text
- Max 3 failed attempts before 15-minute lockout
- Reset only via verified OTP

### Code Pattern
```typescript
import { createHash } from 'node:crypto';

function hashPin(pin: string): string {
  return createHash('sha256').update(pin).digest('hex');
}

function verifyPin(inputPin: string, storedHash: string): boolean {
  return hashPin(inputPin) === storedHash;
}
```

---

## Testing Checklist

### Phone OTP
- [ ] Send OTP to valid Indian number (+91)
- [ ] Receive SMS within 30 seconds
- [ ] Correct OTP → Success
- [ ] Incorrect OTP → Error
- [ ] Expired OTP (>5 min) → Error
- [ ] Invalid phone format → Error

### PIN
- [ ] Create PIN (first time) → Success
- [ ] PIN stored as hash (verify in DB)
- [ ] Correct PIN → Login success
- [ ] Incorrect PIN → Error
- [ ] 3 failed attempts → Lockout
- [ ] Forgot PIN → Reset via OTP

### OAuth
- [ ] Google sign-in → Success
- [ ] Apple sign-in → Success
- [ ] User data captured correctly
- [ ] Role assigned (default: parent)
- [ ] Correct dashboard routing

---

## Success Criteria

- [ ] User signs up with phone number
- [ ] OTP received within 30 seconds
- [ ] OTP verified, account created
- [ ] First-time user creates PIN
- [ ] Returning user logs in with PIN
- [ ] Google OAuth works
- [ ] Apple OAuth works
- [ ] Role-based routing correct
- [ ] Failed attempts tracked/locked
- [ ] PIN reset via OTP works

---

**Status**: 20% Complete
**Blocker**: MSG91 credentials required
**Next**: Configure MSG91 → Build edge functions → Wire FlutterFlow
