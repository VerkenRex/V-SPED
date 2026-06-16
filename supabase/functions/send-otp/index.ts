import "@supabase/functions-js/edge-runtime.d.ts";

Deno.serve(async (req) => {
  try {
    const { phone } = await req.json();

    if (!phone) {
      return Response.json(
        { success: false, message: "Phone number is required" },
        { status: 400 }
      );
    }

    const authKey = Deno.env.get("MSG91_AUTH_KEY")!;
    const templateId = Deno.env.get("MSG91_TEMPLATE_ID")!;
    const senderId = Deno.env.get("MSG91_SENDER_ID")!;

    const response = await fetch("https://control.msg91.com/api/v5/otp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "authkey": authKey,
      },
      body: JSON.stringify({
        template_id: templateId,
        mobile: phone,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      return Response.json(
        { success: false, message: "Failed to send OTP", detail: result },
        { status: 500 }
      );
    }

    return Response.json({
      success: true,
      message: "OTP sent successfully",
    });

  } catch (err) {
    return Response.json(
      { success: false, message: "Server error" },
      { status: 500 }
    );
  }
});
