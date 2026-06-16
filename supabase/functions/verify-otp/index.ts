import "@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

Deno.serve(async (req) => {
  try {
    const { phone, otp_code } = await req.json();

    if (!phone || !otp_code) {
      return Response.json(
        { success: false, message: "Phone and OTP code are required" },
        { status: 400 }
      );
    }

    // Verify OTP using Supabase Auth
    const { data, error } = await supabase.auth.verifyOtp({
      phone: phone,
      token: otp_code,
      type: "sms",
    });

    if (error || !data.user) {
      return Response.json(
        { success: false, message: "Invalid or expired OTP" },
        { status: 401 }
      );
    }

    // Check if user already has a PIN set
    const { data: userData } = await supabase
      .from("users")
      .select("pin_hash, full_name, role")
      .eq("id", data.user.id)
      .single();

    const isNewUser = !userData?.pin_hash;

    return Response.json({
      success: true,
      user_id: data.user.id,
      session_token: data.session?.access_token,
      is_new_user: isNewUser,
      role: userData?.role ?? "parent",
      message: isNewUser ? "OTP verified - please create PIN" : "OTP verified",
    });

  } catch (err) {
    return Response.json(
      { success: false, message: "Server error" },
      { status: 500 }
    );
  }
});
