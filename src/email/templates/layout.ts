/**
 * Building blocks shared by the email templates. Email clients strip <style>
 * blocks and handle modern CSS badly, so everything is inline styles and
 * tables, with a solid-colour fallback behind every gradient.
 */

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function brandRow(): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td style="vertical-align: middle; padding-right: 10px;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="36" height="36" style="background-color: #ec4899; background-image: linear-gradient(135deg, #ec4899 0%, #9333ea 100%); border-radius: 10px;">
            <tr>
              <td align="center" valign="middle" height="36" style="color: #ffffff; font-size: 18px; line-height: 1; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
                &#10084;
              </td>
            </tr>
          </table>
        </td>
        <td style="vertical-align: middle;">
          <span style="font-size: 20px; font-weight: 700; color: #111827; letter-spacing: -0.01em;">Pet Pod</span>
        </td>
      </tr>
    </table>
  `;
}

export function brandFooter(): string {
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top: 36px; border-top: 1px solid #f3f4f6;">
      <tr>
        <td align="center" style="padding-top: 20px; font-size: 12px; color: #9ca3af;">
          No money. Just love.<br />
          <span style="font-weight: 600; color: #6b7280;">Pet Pod</span> &middot; helping pets find homes
        </td>
      </tr>
    </table>
  `;
}
