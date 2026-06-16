import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

// Lockout configuration
const MAX_FAILED_ATTEMPTS = 3;
const LOCKOUT_DURATION_MINUTES = 15;

/**
 * Hash a 4-digit PIN using SHA-256
 */
async function hashPin(pin: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(pin);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { user_id, pin } = await req.json();

    // --- Input Validation ---
    if (!user_id) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "User ID is required.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    if (!pin || !/^\d{4}$/.test(pin)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "PIN must be exactly 4 digits.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // --- Initialize Supabase Admin Client ---
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // --- Get user with PIN data ---
    const { data: user, error: userError } = await supabaseAdmin
      .from("users")
      .select("id, pin_hash, failed_pin_attempts, locked_until, role, full_name, phone")
      .eq("id", user_id)
      .single();

    if (userError || !user) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "User not found.",
        }),
        {
          status: 404,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // --- Check if PIN is set ---
    if (!user.pin_hash) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "No PIN set. Please create a PIN first.",
          needs_pin_creation: true,
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // --- Check lockout status ---
    if (user.locked_until) {
      const lockoutEnd = new Date(user.locked_until);
      const now = new Date();

      if (now < lockoutEnd) {
        const remainingMinutes = Math.ceil(
          (lockoutEnd.getTime() - now.getTime()) / 60000
        );
        return new Response(
          JSON.stringify({
            success: false,
            message: `Account locked. Try again in ${remainingMinutes} minute(s).`,
            locked: true,
            locked_until: user.locked_until,
          }),
          {
            status: 429,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      } else {
        // Lockout expired - reset attempts
        await supabaseAdmin
          .from("users")
          .update({
            failed_pin_attempts: 0,
            locked_until: null,
          })
          .eq("id", user_id);
      }
    }

    // --- Verify PIN ---
    const inputHash = await hashPin(pin);
    const isValid = inputHash === user.pin_hash;

    if (!isValid) {
      // Increment failed attempts
      const newAttempts = (user.failed_pin_attempts || 0) + 1;
      const updateData: Record<string, unknown> = {
        failed_pin_attempts: newAttempts,
      };

      // Lock account if max attempts reached
      if (newAttempts >= MAX_FAILED_ATTEMPTS) {
        const lockUntil = new Date();
        lockUntil.setMinutes(lockUntil.getMinutes() + LOCKOUT_DURATION_MINUTES);
        updateData.locked_until = lockUntil.toISOString();
      }

      await supabaseAdmin
        .from("users")
        .update(updateData)
        .eq("id", user_id);

      const remainingAttempts = MAX_FAILED_ATTEMPTS - newAttempts;

      if (newAttempts >= MAX_FAILED_ATTEMPTS) {
        return new Response(
          JSON.stringify({
            success: false,
            message: `Too many failed attempts. Account locked for ${LOCKOUT_DURATION_MINUTES} minutes.`,
            locked: true,
            remaining_attempts: 0,
          }),
          {
            status: 429,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }

      return new Response(
        JSON.stringify({
          success: false,
          message: `Incorrect PIN. ${remainingAttempts} attempt(s) remaining.`,
          remaining_attempts: remainingAttempts,
        }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // --- PIN is correct! ---

    // Reset failed attempts on success
    await supabaseAdmin
      .from("users")
      .update({
        failed_pin_attempts: 0,
        locked_until: null,
        last_login: new Date().toISOString(),
      })
      .eq("id", user_id);

    // Generate a Supabase session for the user
    // Using admin to get user's auth info and sign them in
    const { data: authUser, error: authError } =
      await supabaseAdmin.auth.admin.getUserById(user_id);

    let session = null;
    if (authUser?.user?.email) {
      // Generate a magic link token that can be used as session
      const { data: linkData } =
        await supabaseAdmin.auth.admin.generateLink({
          type: "magiclink",
          email: authUser.user.email,
        });
      session = linkData;
    }

    return new Response(
      JSON.stringify({
        success: true,
        message: "PIN verified successfully",
        user_id: user_id,
        role: user.role || "parent",
        full_name: user.full_name || null,
        phone: user.phone || null,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("verify-pin error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        message: "Internal server error",
      }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  }
});
