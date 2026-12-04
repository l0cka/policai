export interface EmailMessage {
  to: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
  tag?: string;
}

export interface EmailSendResult {
  provider: 'postmark';
  messageId: string;
}

export interface EmailTransport {
  send(message: EmailMessage): Promise<EmailSendResult>;
}

export interface PostmarkConfig {
  serverToken: string;
  from: string;
  messageStream?: string;
  legalEntityFooter?: string;
  fetchImpl?: typeof fetch;
}

export const DEFAULT_FROM_EMAIL = 'Policai Audit <audit@policai.org>';
export const DEFAULT_LEGAL_ENTITY_FOOTER =
  'Policai Audit is operated by Tideflow Pty Ltd (ACN 695 473 093, ABN 84 695 473 093), Sydney, NSW, Australia. Contact: audit@policai.org';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function createPostmarkTransportFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): EmailTransport | null {
  const serverToken = env.POSTMARK_SERVER_TOKEN?.trim();
  if (!serverToken) return null;
  return createPostmarkTransport({
    serverToken,
    from: env.AUDIT_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL,
    legalEntityFooter: env.LEGAL_ENTITY_FOOTER?.trim() || DEFAULT_LEGAL_ENTITY_FOOTER,
  });
}

export function createPostmarkTransport(config: PostmarkConfig): EmailTransport {
  const fetchImpl = config.fetchImpl ?? fetch;
  const messageStream = config.messageStream ?? 'outbound';
  const footer = config.legalEntityFooter ?? DEFAULT_LEGAL_ENTITY_FOOTER;

  return {
    async send(message: EmailMessage): Promise<EmailSendResult> {
      const response = await fetchImpl('https://api.postmarkapp.com/email', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Postmark-Server-Token': config.serverToken,
        },
        body: JSON.stringify({
          From: config.from,
          To: message.to,
          Subject: message.subject,
          TextBody: `${message.textBody}\n\n${footer}`,
          ...(message.htmlBody
            ? { HtmlBody: `${message.htmlBody}<p>${escapeHtml(footer).replace(/\n/g, '<br>')}</p>` }
            : {}),
          ...(message.tag ? { Tag: message.tag } : {}),
          MessageStream: messageStream,
        }),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`Postmark error (${response.status}): ${detail}`);
      }

      const payload = (await response.json()) as { MessageID?: string };
      if (!payload.MessageID) {
        throw new Error('Postmark response did not include MessageID');
      }

      return {
        provider: 'postmark',
        messageId: payload.MessageID,
      };
    },
  };
}
