import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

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
    const { phone } = await req.json();

    // Validate phone number format (Indian +91)
    if (!phone || !/^\+91\d{10}$/.test(phone)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "Invalid phone number. Must be +91 followed by 10 digits.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // Get MSG91 credentials from secrets
    const authKey = Deno.env.get("MSG91_AUTH_KEY");
    const templateId = Deno.env.get("MSG91_TEMPLATE_ID");
    const senderId = Deno.env.get("MSG91_SENDER_ID");

    if (!authKey || !templateId) {
      console.error("MSG91 credentials not configured");
      return new Response(
        JSON.stringify({
          success: false,
          message: "SMS service not configured. Contact support.",
        }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // Strip +91 prefix for MSG91 (they expect country code separate)
    const mobileNumber = phone.replace("+91", "");

    // Send OTP via MSG91 OTP API
    const msg91Response = await fetch(
      `https://control.msg91.com/api/v5/otp?template_id=${templateId}&mobile=91${mobileNumber}&authkey=${authKey}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          Param1: "V-SPED", // Template variable if needed
        }),
      }
    );

    const msg91Data = await msg91Response.json();

    if (msg91Data.type === "success") {
      return new Response(
        JSON.stringify({
          success: true,
          message: "OTP sent successfully",
          request_id: msg91Data.request_id,
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    } else {
      console.error("MSG91 error:", msg91Data);
      return new Response(
        JSON.stringify({
          success: false,
          message: msg91Data.message || "Failed to send OTP. Try again.",
        }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }
  } catch (error) {
    console.error("send-otp error:", error);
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
