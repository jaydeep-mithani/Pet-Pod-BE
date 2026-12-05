import { brandFooter, brandRow, escapeHtml } from './layout';

export interface NewMessagesThread {
  senderName: string;
  /** Listings may be unnamed. */
  petName: string | null;
  /** Messages this email covers in the conversation. */
  count: number;
  /** Body of the newest one, shown as a preview. */
  latestBody: string;
  /** Deep link to the conversation. */
  url: string;
}

interface NewMessagesTemplateArgs {
  recipientName: string;
  /** Newest first. Must not be empty. */
  threads: NewMessagesThread[];
  /** The chat inbox, for emails covering several conversations. */
  inboxUrl: string;
  /** Where the recipient can turn these emails off. */
  settingsUrl: string;
}

export const SNIPPET_MAX_LENGTH = 160;

export function newMessagesTemplate({
  recipientName,
  threads,
  inboxUrl,
  settingsUrl,
}: NewMessagesTemplateArgs): { subject: string; html: string } {
  const [first] = threads;
  const subject =
    threads.length === 1
      ? `${first.senderName} sent you ${messageCount(first.count, 'a message')}${first.petName ? ` about ${first.petName}` : ' on Pet Pod'}`
      : `You have new messages in ${threads.length} conversations on Pet Pod`;
  const preheader =
    threads.length === 1
      ? snippet(first.latestBody)
      : `${threads
          .map((t) => t.senderName)
          .filter((name, i, all) => all.indexOf(name) === i)
          .join(', ')} wrote to you.`;
  const [buttonUrl, buttonLabel] =
    threads.length === 1
      ? [first.url, 'Reply on Pet Pod']
      : [inboxUrl, 'Open your messages'];

  const html = `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #fff1f2;">
    <!-- Preheader: hidden first text line shown in inbox preview. -->
    <div style="display:none;font-size:1px;color:#fff1f2;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">
      ${escapeHtml(preheader)}
    </div>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: #fff1f2; background-image: linear-gradient(135deg, #fff1f2 0%, #fffbeb 50%, #fff1f2 100%);">
      <tr>
        <td align="center" style="padding: 40px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width: 560px;">
            <tr>
              <td style="background-color: #ffffff; border-radius: 24px; padding: 40px 32px; box-shadow: 0 25px 50px -12px rgba(17, 24, 39, 0.10); font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #111827;">

                ${brandRow()}

                <h1 style="margin: 32px 0 12px; font-size: 24px; font-weight: 700; color: #111827; line-height: 1.3; letter-spacing: -0.02em;">
                  ${
                    threads.length === 1 && first.count === 1
                      ? 'A new message'
                      : 'New messages'
                  } for you, ${escapeHtml(recipientName)}.
                </h1>
                <p style="margin: 0 0 24px; font-size: 15px; color: #4b5563; line-height: 1.65;">
                  ${
                    threads.length === 1
                      ? 'Someone is waiting to hear back from you.'
                      : 'People are waiting to hear back from you.'
                  }
                </p>

                ${threads.map((t) => threadCard(t, threads.length > 1)).join('\n')}

                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                  <tr>
                    <td align="center" style="padding: 12px 0 28px;">
                      <a href="${escapeHtml(buttonUrl)}" style="display: inline-block; background-color: #9333ea; background-image: linear-gradient(135deg, #ec4899 0%, #9333ea 100%); color: #ffffff; text-decoration: none; font-weight: 600; font-size: 15px; padding: 14px 28px; border-radius: 999px; letter-spacing: 0.01em;">
                        ${buttonLabel}
                      </a>
                    </td>
                  </tr>
                </table>

                <p style="margin: 0; font-size: 13px; color: #6b7280; line-height: 1.6;">
                  We email you when a message hasn’t reached any of your devices for a few minutes, at most once per conversation until you read it.
                  <a href="${escapeHtml(settingsUrl)}" style="color: #be185d; text-decoration: underline;">Turn these emails off</a> in your account settings.
                </p>

                ${brandFooter()}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>
`;

  return { subject, html };
}

/** withLink: a single-conversation email links from its button instead. */
function threadCard(thread: NewMessagesThread, withLink: boolean): string {
  return `
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-bottom: 12px;">
                  <tr>
                    <td style="background-color: #fdf2f8; border: 1px solid #fbcfe8; border-radius: 16px; padding: 18px 20px;">
                      <p style="margin: 0 0 6px; font-size: 13px; color: #9d174d; font-weight: 600;">
                        ${escapeHtml(thread.senderName)}${
                          thread.petName
                            ? ` &middot; about ${escapeHtml(thread.petName)}`
                            : ''
                        }${
                          thread.count > 1
                            ? ` &middot; ${thread.count} new messages`
                            : ''
                        }
                      </p>
                      <p style="margin: 0 0 10px; font-size: 15px; color: #111827; line-height: 1.55; word-break: break-word;">
                        “${escapeHtml(snippet(thread.latestBody))}”
                      </p>
                      ${
                        withLink
                          ? `<a href="${escapeHtml(thread.url)}" style="font-size: 13px; font-weight: 600; color: #be185d; text-decoration: underline;">Open conversation</a>`
                          : ''
                      }
                    </td>
                  </tr>
                </table>`;
}

function messageCount(count: number, one: string): string {
  return count === 1 ? one : `${count} messages`;
}

/** Single-line preview, cut at a word boundary where one is close. */
export function snippet(body: string): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat.length <= SNIPPET_MAX_LENGTH) return flat;
  const cut = flat.slice(0, SNIPPET_MAX_LENGTH - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > SNIPPET_MAX_LENGTH * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
