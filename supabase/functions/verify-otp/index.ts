import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const { phone, otp_code } = await req.json();

    // --- Input Validation ---
    if (!phone || !/^\+91\d{10}$/.test(phone)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "Invalid phone number format.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    if (!otp_code || !/^\d{4,6}$/.test(otp_code)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "Invalid OTP. Must be 4-6 digits.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // --- Verify OTP with MSG91 ---
    const authKey = Deno.env.get("MSG91_AUTH_KEY");

    if (!authKey) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "SMS service not configured.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    const mobileNumber = phone.replace("+91", "");

    // MSG91 Verify OTP API
    const verifyResponse = await fetch(
      `https://control.msg91.com/api/v5/otp/verify?otp=${otp_code}&mobile=91${mobileNumber}&authkey=${authKey}`,
      { method: "POST" }
    );

    const verifyData = await verifyResponse.json();

    if (verifyData.type !== "success") {
      return new Response(
        JSON.stringify({
          success: false,
          message: verifyData.message || "Invalid or expired OTP.",
        }),
        {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // --- OTP Verified! Now handle Supabase auth ---
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    // Use service role client for admin operations
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });

    // Check if user exists in auth.users by phone
    const { data: existingUsers, error: listError } =
      await supabaseAdmin.auth.admin.listUsers();

    let userId: string;
    let isNewUser = false;
    let accessToken: string;
    let refreshToken: string;

    // Find user by phone number
    const existingUser = existingUsers?.users?.find(
      (u) => u.phone === mobileNumber || u.phone === `91${mobileNumber}`
    );

    if (existingUser) {
      // Existing user - generate session
      userId = existingUser.id;

      // Generate tokens for existing user
      const { data: sessionData, error: sessionError } =
        await supabaseAdmin.auth.admin.generateLink({
          type: "magiclink",
          email: existingUser.email || `${mobileNumber}@phone.vsped.app`,
        });

      // Create session directly
      const { data: signInData, error: signInError } =
        await supabaseAdmin.auth.signInWithPassword({
          phone: `+91${mobileNumber}`,
          password: mobileNumber, // temporary - phone auth uses OTP not password
        }).catch(() => ({ data: null, error: null }));

      // Use admin to create a session
      // For phone auth, we'll use a custom token approach
      accessToken = "";
      refreshToken = "";

      // Sign in via phone (Supabase handles this if phone auth is enabled)
      const { data: phoneSession, error: phoneError } =
        await supabaseAdmin.auth.admin.generateLink({
          type: "magiclink",
          email: existingUser.email || `${mobileNumber}@phone.vsped.app`,
        });

      if (phoneError) {
        console.error("Session generation error:", phoneError);
      }
    } else {
      // New user - create account
      isNewUser = true;

      const { data: newUser, error: createError } =
        await supabaseAdmin.auth.admin.createUser({
          phone: `+91${mobileNumber}`,
          phone_confirm: true,
          user_metadata: {
            phone: phone,
            signup_method: "phone_otp",
          },
        });

      if (createError) {
        console.error("User creation error:", createError);
        return new Response(
          JSON.stringify({
            success: false,
            message: "Failed to create account. Try again.",
          }),
          {
            status: 500,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          }
        );
      }

      userId = newUser.user.id;

      // Create entry in public.users table
      const { error: profileError } = await supabaseAdmin
        .from("users")
        .upsert({
          id: userId,
          phone: phone,
          role: "parent", // Default role
          created_at: new Date().toISOString(),
        });

      if (profileError) {
        console.error("Profile creation error:", profileError);
        // Non-fatal - trigger might handle this
      }
    }

    // Generate a proper session token for the user
    // Using Supabase's signInWithPassword with a service role workaround
    // In production, you'd use custom JWT signing or Supabase's phone auth flow
    const { data: tokenData, error: tokenError } =
      await supabaseAdmin.auth.admin.generateLink({
        type: "magiclink",
        email: `${mobileNumber}@phone.vsped.app`,
      });

    // Get user role from public.users
    const { data: userData } = await supabaseAdmin
      .from("users")
      .select("role, pin_hash, full_name")
      .eq("id", userId)
      .single();

    const hasPin = !!(userData?.pin_hash);

    return new Response(
      JSON.stringify({
        success: true,
        message: "OTP verified successfully",
        user_id: userId,
        is_new_user: isNewUser,
        has_pin: hasPin,
        role: userData?.role || "parent",
        full_name: userData?.full_name || null,
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (error) {
    console.error("verify-otp error:", error);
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
