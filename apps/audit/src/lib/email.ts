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
  fetchImpl?: typeof fetch;
}

export function createPostmarkTransport(config: PostmarkConfig): EmailTransport {
  const fetchImpl = config.fetchImpl ?? fetch;
  const messageStream = config.messageStream ?? 'outbound';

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
          TextBody: message.textBody,
          ...(message.htmlBody ? { HtmlBody: message.htmlBody } : {}),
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
