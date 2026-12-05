import type { ReportReason } from '@prisma/client';

export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  SCAM: 'Scam or asking for money',
  ANIMAL_WELFARE: 'Animal welfare concern',
  HARASSMENT: 'Harassment or abuse',
  INAPPROPRIATE: 'Inappropriate content',
  SPAM: 'Spam or fake listing',
  OTHER: 'Something else',
};
