export interface FailureAlertPayload {
  subject: string;
  workerId: string;
  errors: Array<{ jobId: string; error: string }>;
  reconciledCount?: number;
  timestampUtc?: string;
}

export interface FailureAlertConfig {
  webhookUrl?: string;
  resendApiKey?: string;
  alertEmailTo?: string;
  alertEmailFrom?: string;
  fetchImpl?: typeof fetch;
}

/**
 * Sends operational failure alerts via configured webhook and/or Resend email API.
 * Silently no-ops when no alert destination is configured so publishing never crashes
 * due to missing notification secrets.
 */
export async function sendFailureAlert(
  payload: FailureAlertPayload,
  config: FailureAlertConfig = {}
): Promise<{ sent: boolean; channel?: 'webhook' | 'resend'; error?: string }> {
  const fetchImpl = config.fetchImpl ?? globalThis.fetch;
  const ts = payload.timestampUtc || new Date().toISOString();

  if (config.webhookUrl && /^https:\/\//i.test(config.webhookUrl.trim())) {
    try {
      const res = await fetchImpl(config.webhookUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `[Daily Deploy Alert] ${payload.subject} (${payload.errors.length} error(s), worker=${payload.workerId})`,
          timestampUtc: ts,
          reconciledCount: payload.reconciledCount ?? 0,
          errors: payload.errors.slice(0, 10),
        }),
      });
      if (!res.ok) return { sent: false, channel: 'webhook', error: `Webhook HTTP ${res.status}` };
      return { sent: true, channel: 'webhook' };
    } catch (err) {
      return { sent: false, channel: 'webhook', error: err instanceof Error ? err.message : String(err) };
    }
  }

  if (config.resendApiKey && config.alertEmailTo) {
    const lines = [
      `Worker: ${payload.workerId}`,
      `Time (UTC): ${ts}`,
      `Reconciled / Interrupted: ${payload.reconciledCount ?? 0}`,
      '',
      'Errors:',
      ...payload.errors.slice(0, 20).map((e) => `- ${e.jobId}: ${e.error}`),
    ];
    try {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${config.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: config.alertEmailFrom || 'alerts@thedailydeploy.com',
          to: [config.alertEmailTo],
          subject: `[Daily Deploy] ${payload.subject}`,
          text: lines.join('\n'),
        }),
      });
      if (!res.ok) return { sent: false, channel: 'resend', error: `Resend HTTP ${res.status}` };
      return { sent: true, channel: 'resend' };
    } catch (err) {
      return { sent: false, channel: 'resend', error: err instanceof Error ? err.message : String(err) };
    }
  }

  return { sent: false };
}
