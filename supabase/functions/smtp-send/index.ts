import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {
  corsHeaders,
  json,
  loadIntegrationSettings,
  requireStaff,
  statusOf,
} from "../_shared/staffAuth.ts";

interface EmailAttachment {
  filename: string;
  content: string;
  encoding: string;
  contentType?: string;
  cid?: string;
}

interface SendEmailPayload {
  action: "send" | "test";
  to: string;
  subject?: string;
  html?: string;
  text?: string;
  attachments?: EmailAttachment[];
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    await requireStaff(req);

    const payload: SendEmailPayload = await req.json();
    const { action, to } = payload;
    const settings = await loadIntegrationSettings();

    if (!settings.smtp_host || !settings.smtp_user || !settings.smtp_password) {
      return json(400, {
        success: false,
        error: "SMTP configuratie onvolledig: sla host, user en password op in Integraties en probeer opnieuw",
      });
    }

    const nodemailer = await import("npm:nodemailer@6.9.9");

    const transporter = nodemailer.default.createTransport({
      host: settings.smtp_host,
      port: settings.smtp_port || 587,
      secure: (settings.smtp_port || 587) === 465,
      auth: {
        user: settings.smtp_user,
        pass: settings.smtp_password,
      },
      tls: {
        // Validate the SMTP server certificate against system CAs.
        rejectUnauthorized: true,
      },
    });

    const fromAddress = settings.smtp_from_email || settings.smtp_user;
    const fromDisplay = settings.smtp_from_name
      ? `"${settings.smtp_from_name}" <${fromAddress}>`
      : fromAddress;

    if (action === "test") {
      const info = await transporter.sendMail({
        from: fromDisplay,
        to: to || settings.smtp_user,
        subject: "HAL5 Factuurmanager - SMTP Test",
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
            <h2 style="color: #1a1a2e;">SMTP Verbinding Succesvol</h2>
            <p>Deze test-e-mail bevestigt dat de SMTP koppeling correct is geconfigureerd.</p>
            <hr style="border: 1px solid #eee; margin: 20px 0;" />
            <p style="color: #666; font-size: 12px;">Verzonden via HAL5 Factuurmanager</p>
          </div>
        `,
        text: "SMTP verbinding succesvol. Deze test-e-mail bevestigt dat de SMTP koppeling correct is geconfigureerd.",
      });

      return json(200, { success: true, messageId: info.messageId });
    }

    if (action === "send") {
      if (!payload.subject) {
        return json(400, {
          success: false,
          error: "Onderwerp is verplicht voor het verzenden van e-mails",
        });
      }

      const mailOptions: Record<string, unknown> = {
        from: fromDisplay,
        to,
        subject: payload.subject,
        html: payload.html,
        text: payload.text,
      };

      if (payload.attachments && payload.attachments.length > 0) {
        mailOptions.attachments = payload.attachments.map((att) => {
          const item: Record<string, unknown> = {
            filename: att.filename,
            content: att.content,
            encoding: att.encoding || "base64",
            contentType: att.contentType || "application/pdf",
          };
          if (att.cid) {
            item.cid = att.cid;
          }
          return item;
        });
      }

      const info = await transporter.sendMail(mailOptions);
      return json(200, { success: true, messageId: info.messageId });
    }

    return json(400, {
      success: false,
      error: "Onbekende actie. Gebruik 'send' of 'test'.",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Onbekende fout";
    return json(statusOf(err), { success: false, error: message });
  }
});
