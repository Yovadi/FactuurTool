import { supabase, type CompanySettings } from '../lib/supabase';
import { staffEdgeFetch } from './staffEdge';

export type EmailMethod = 'smtp' | 'graph' | 'resend' | 'outlook';

export type EmailLog = {
  id: string;
  to_email: string;
  to_name: string;
  subject: string;
  body: string;
  method: EmailMethod;
  status: 'sent' | 'failed' | 'pending';
  error_message: string | null;
  invoice_id: string | null;
  credit_note_id: string | null;
  attachment_name: string;
  sent_at: string;
  created_at: string;
};

type SendEmailParams = {
  to: string;
  toName?: string;
  subject: string;
  body: string;
  html?: string;
  attachmentBase64?: string;
  attachmentName?: string;
  invoiceId?: string;
  creditNoteId?: string;
};

function parseDataUrl(dataUrl: string): { contentType: string; base64: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return { contentType: match[1], base64: match[2] };
}

function getSignatureAttachment(settings: CompanySettings): { filename: string; content: string; encoding: string; contentType: string; cid: string } | null {
  if (!settings.email_signature_image) return null;
  const parsed = parseDataUrl(settings.email_signature_image);
  if (!parsed) return null;
  const ext = parsed.contentType.split('/')[1] || 'png';
  return {
    filename: `signature.${ext}`,
    content: parsed.base64,
    encoding: 'base64',
    contentType: parsed.contentType,
    cid: 'signature-image',
  };
}

function getActiveMethod(settings: CompanySettings): EmailMethod | null {
  if (settings.smtp_enabled && settings.smtp_connected) return 'smtp';
  if (settings.graph_enabled && settings.graph_connected) return 'graph';
  if (settings.resend_enabled && settings.resend_connected) return 'resend';
  return null;
}

export function getActiveEmailMethodLabel(settings: CompanySettings | null): string | null {
  if (!settings) return null;
  const method = getActiveMethod(settings);
  if (!method) return null;
  const labels: Record<EmailMethod, string> = {
    smtp: 'SMTP',
    graph: 'Microsoft Graph',
    resend: 'Resend',
    outlook: 'Outlook',
  };
  return labels[method];
}

export function isEmailConfigured(settings: CompanySettings | null): boolean {
  if (!settings) return false;
  return getActiveMethod(settings) !== null;
}

export async function sendEmail(
  settings: CompanySettings,
  params: SendEmailParams
): Promise<{ success: boolean; error?: string }> {
  const method = getActiveMethod(settings);
  if (!method) {
    return { success: false, error: 'Geen e-mail methode geconfigureerd' };
  }

  const logEntry = {
    to_email: params.to,
    to_name: params.toName || '',
    subject: params.subject,
    body: params.body,
    method,
    status: 'pending' as const,
    invoice_id: params.invoiceId || null,
    credit_note_id: params.creditNoteId || null,
    attachment_name: params.attachmentName || '',
  };

  const { data: logRow } = await supabase
    .from('email_logs')
    .insert(logEntry)
    .select('id')
    .maybeSingle();

  try {
    let result: { success: boolean; error?: string };

    if (method === 'smtp') {
      result = await sendViaSMTP(settings, params);
    } else if (method === 'graph') {
      result = await sendViaGraph(settings, params);
    } else if (method === 'resend') {
      result = await sendViaResend(settings, params);
    } else {
      result = { success: false, error: 'Onbekende methode' };
    }

    if (logRow?.id) {
      await supabase
        .from('email_logs')
        .update({
          status: result.success ? 'sent' : 'failed',
          error_message: result.error || null,
          sent_at: new Date().toISOString(),
        })
        .eq('id', logRow.id);
    }

    return result;
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : 'Onbekende fout';
    if (logRow?.id) {
      await supabase
        .from('email_logs')
        .update({ status: 'failed', error_message: errorMsg })
        .eq('id', logRow.id);
    }
    return { success: false, error: errorMsg };
  }
}

function buildMailBody(
  params: SendEmailParams,
  settings: CompanySettings,
  action: 'send'
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    action,
    to: params.to,
    subject: params.subject,
    text: params.body,
    html: params.html,
  };

  const attachments: Array<Record<string, unknown>> = [];
  if (params.attachmentBase64 && params.attachmentName) {
    attachments.push({
      filename: params.attachmentName,
      content: params.attachmentBase64,
      encoding: 'base64',
    });
  }
  const sigAttachment = getSignatureAttachment(settings);
  if (sigAttachment && params.html) {
    attachments.push(sigAttachment);
  }
  if (attachments.length > 0) {
    body.attachments = attachments;
  }
  return body;
}

async function sendViaSMTP(
  settings: CompanySettings,
  params: SendEmailParams
): Promise<{ success: boolean; error?: string }> {
  const response = await staffEdgeFetch('smtp-send', buildMailBody(params, settings, 'send'));
  return await response.json();
}

async function sendViaGraph(
  settings: CompanySettings,
  params: SendEmailParams
): Promise<{ success: boolean; error?: string }> {
  const response = await staffEdgeFetch('graph-send', buildMailBody(params, settings, 'send'));
  return await response.json();
}

async function sendViaResend(
  settings: CompanySettings,
  params: SendEmailParams
): Promise<{ success: boolean; error?: string }> {
  const response = await staffEdgeFetch('resend-send', buildMailBody(params, settings, 'send'));
  return await response.json();
}

export async function loadEmailLogs(limit = 50): Promise<EmailLog[]> {
  const { data } = await supabase
    .from('email_logs')
    .select('*')
    .order('sent_at', { ascending: false })
    .limit(limit);

  return (data || []) as EmailLog[];
}
