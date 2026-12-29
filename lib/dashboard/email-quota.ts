import { defineType } from 'sanity';

export const emailQuota = defineType({
  name: 'emailQuota',
  type: 'document',
  title: 'Email provider daily quota',
  fields: [
    { name: 'lastResetDate', type: 'date' },
    {
      name: 'sentTodayResend',
      type: 'number',
      title: 'Sent today (Resend)',
      initialValue: 0,
    },
    {
      name: 'sentTodayBrevo',
      type: 'number',
      title: 'Sent today (Brevo)',
      initialValue: 0,
    },
    {
      name: 'sentTodaySender',
      type: 'number',
      title: 'Sent today (Sender)',
      initialValue: 0,
    },
  ],
  // Optional – guard against duplicates
  validation: (Rule: any) => Rule.unique(),
});
