import { brandFooter, brandRow, escapeHtml } from './layout';

interface NewReportTemplateArgs {
  reasonLabel: string;
  /** What was reported, e.g. `the listing “Biscuit” by Olive`. */
  targetLabel: string;
  reporterName: string;
  details?: string | null;
  reviewUrl: string;
}

/** Sent to admins when someone files a report. */
export function newReportTemplate({
  reasonLabel,
  targetLabel,
  reporterName,
  details,
  reviewUrl,
}: NewReportTemplateArgs): { subject: string; html: string } {
  const subject = `New report: ${reasonLabel}`;

  const html = `
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(subject)}</title>
  </head>
  <body style="margin: 0; padding: 0; background-color: #f9fafb;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: #f9fafb;">
      <tr>
        <td align="center" style="padding: 40px 16px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width: 560px;">
            <tr>
              <td style="background-color: #ffffff; border-radius: 24px; padding: 40px 32px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #111827;">

                ${brandRow()}

                <h1 style="margin: 32px 0 12px; font-size: 22px; font-weight: 700; color: #111827; line-height: 1.3;">
                  ${escapeHtml(reasonLabel)}
                </h1>
                <p style="margin: 0 0 20px; font-size: 15px; color: #4b5563; line-height: 1.65;">
                  ${escapeHtml(reporterName)} reported ${escapeHtml(targetLabel)}.
                </p>
                ${
                  details
                    ? `<p style="margin: 0 0 24px; padding: 16px 18px; background-color: #f3f4f6; border-radius: 12px; font-size: 14px; color: #111827; line-height: 1.6; white-space: pre-line; word-break: break-word;">${escapeHtml(details)}</p>`
                    : ''
                }
                <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                  <tr>
                    <td align="center" style="padding: 8px 0 8px;">
                      <a href="${escapeHtml(reviewUrl)}" style="display: inline-block; background-color: #111827; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 15px; padding: 14px 28px; border-radius: 999px;">
                        Review reports
                      </a>
                    </td>
                  </tr>
                </table>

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
