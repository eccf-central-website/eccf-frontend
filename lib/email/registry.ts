/**
 * Automated email registry.
 *
 * One definition per automated email the app sends. The `defaults` reproduce
 * the copy that lived in code before the email desk existed; Sanity documents
 * (`emailTemplate`) override them at send time, and `emailSettings` overrides
 * the shared branding.
 *
 * Pure module: imported by both the server send sites and the dashboard
 * editor/preview (client), so it must stay free of `server-only` imports.
 */

import { FONT_SANS, type EmailDetailRow } from './render-core'

export type NoticeTone = 'info' | 'success' | 'warning' | 'neutral'

export type EmailBlockStyle =
  | 'paragraph'
  | 'lead'
  | 'sectionTitle'
  | 'notice'
  | 'divider'
  | 'list'
  | 'button'
  | 'code'
  | 'details'
  | 'raw'

export interface EmailTemplateBlock {
  _key?: string
  style: EmailBlockStyle
  /** Paragraph / list (one item per line) / button label / notice body / details rows (`Label | Value`). */
  text?: string
  /** Notice heading. */
  title?: string
  tone?: NoticeTone
  /** Button URL. Supports {{variables}}. */
  href?: string
  /** Code block caption (the code itself comes from {{otp}}). */
  caption?: string
  /** Code block fine print. */
  note?: string
}

export interface EmailTemplateContent {
  enabled: boolean
  subject: string
  preheader: string
  eyebrow: string
  title: string
  blocks: EmailTemplateBlock[]
  signatureName: string
  signatureRole: string
  footerNote: string
}

/** Global look & feel shared by every email. */
export interface EmailBranding {
  organisationName: string
  shortName: string
  motto: string
  venue: string
  address: string
  servicesLine: string
  siteUrl: string
  logoUrl: string
  headerWordmark: string
  headerLabel: string
  brandColor: string
  brandLightColor: string
  inkColor: string
  bodyColor: string
  mutedColor: string
  hairlineColor: string
  backgroundColor: string
  headingFont: string
  bodyFont: string
}

export const DEFAULT_BRANDING: EmailBranding = {
  organisationName: 'Edo State University Christian Campus Fellowship',
  shortName: 'ECCF',
  motto: 'Raising Spiritual Dynamites and Academic Giants.',
  venue: 'NLT 5, Faculty of Law, ESUI',
  address: 'Edo State University Iyamho (ESUI), Edo State, Nigeria',
  servicesLine: 'Sunday Worship Encounter 08:00 AM · Wednesday Bible Study 04:50 PM',
  siteUrl: 'https://eccffamily.org',
  logoUrl: '/logos/eccf-email-logo.png',
  headerWordmark: 'Edo State University Christian Campus Fellowship',
  headerLabel: 'ECCF · Official Mail',
  brandColor: '#0077cc',
  brandLightColor: '#0095ff',
  inkColor: '#0f172a',
  bodyColor: '#3d4c63',
  mutedColor: '#71809a',
  hairlineColor: '#e6ecf4',
  backgroundColor: '#f4f7fb',
  headingFont: "'Belleza', 'Segoe UI', Arial, sans-serif",
  bodyFont: "'Work Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
}

export interface EmailVariableDefinition {
  key: string
  description: string
  sample: string
}

export interface ManagedEmailDefinition {
  /** Stable key stored in Sanity and used by send sites. */
  key: string
  name: string
  category: 'Workforce' | 'Leadership' | 'Intake alerts' | 'Bulletins'
  description: string
  trigger: string
  audience: string
  /** `text` emails are plain-text notifications with no HTML layout. */
  format: 'html' | 'text'
  variables: EmailVariableDefinition[]
  /** Example rows for the `details` block in the preview. */
  sampleDetails?: EmailDetailRow[]
  defaults: EmailTemplateContent
}

const base = (
  partial: Partial<EmailTemplateContent> & Pick<EmailTemplateContent, 'subject'>
): EmailTemplateContent => ({
  enabled: true,
  preheader: '',
  eyebrow: '',
  title: '',
  blocks: [],
  signatureName: '',
  signatureRole: '',
  footerNote: '',
  ...partial,
})

export const MANAGED_EMAILS: readonly ManagedEmailDefinition[] = [
  /* ------------------------------------------------------------------ */
  /* Workforce                                                           */
  /* ------------------------------------------------------------------ */
  {
    key: 'workforce.verification',
    name: 'Worker profile verification code',
    category: 'Workforce',
    description: 'Security code sent before a worker can open or update their profile.',
    trigger: 'A worker requests to update their profile',
    audience: 'The worker',
    format: 'html',
    variables: [
      { key: 'fullName', description: 'Worker name (falls back to "Beloved Worker")', sample: 'Grace Adeyemi' },
      { key: 'otp', description: '6-digit verification code', sample: '482915' },
      { key: 'confirmationUrl', description: 'One-click unlock link', sample: 'https://eccffamily.org/register?selfServiceToken=demo' },
    ],
    defaults: base({
      subject: '[ECCF Workforce] Your Verification Code: {{otp}}',
      preheader: 'Your ECCF verification code is {{otp}}. It expires in 15 minutes.',
      eyebrow: 'Workforce · Security check',
      title: 'Verify your worker profile',
      blocks: [
        { style: 'paragraph', text: 'Hello {{fullName}},' },
        {
          style: 'paragraph',
          text: 'We received a request to open and update your workforce profile on the ECCF portal. For your protection and privacy, your details stay locked until this check is complete.',
        },
        { style: 'code', caption: 'Your 6-digit verification code', note: 'Enter this code on the registration page to unlock your profile.' },
        { style: 'paragraph', text: 'Prefer one click? Use the button below instead of typing the code.' },
        { style: 'button', text: 'Unlock my worker profile', href: '{{confirmationUrl}}' },
        {
          style: 'notice',
          title: 'This code expires in 15 minutes',
          text: 'If you did not ask to update your profile, you can safely ignore this email. Nothing will change until the code is used.',
          tone: 'neutral',
        },
      ],
      footerNote: 'You received this email because someone requested access to a worker profile linked to this address.',
    }),
  },
  {
    key: 'workforce.registrationOtp',
    name: 'Registration email confirmation code',
    category: 'Workforce',
    description: 'Confirms the registrant owns the email address before registration proceeds.',
    trigger: 'A worker starts a registration',
    audience: 'The registrant',
    format: 'html',
    variables: [
      { key: 'firstName', description: 'First name (falls back to "Beloved Worker")', sample: 'Grace' },
      { key: 'otp', description: '6-digit confirmation code', sample: '731204' },
    ],
    defaults: base({
      subject: '[ECCF Workforce] Confirm your email: {{otp}}',
      preheader: 'Your ECCF confirmation code is {{otp}}. It expires in 10 minutes.',
      eyebrow: 'Workforce · Email confirmation',
      title: 'Confirm your email address',
      blocks: [
        { style: 'paragraph', text: 'Hello {{firstName}},' },
        {
          style: 'paragraph',
          text: 'You started a worker registration on the ECCF portal. Enter the code below on the registration page to confirm that this email address belongs to you.',
        },
        { style: 'code', caption: 'Your 6-digit confirmation code', note: 'The code expires in 10 minutes.' },
        {
          style: 'notice',
          title: 'Keep this code to yourself',
          text: 'ECCF will never ask you to share this code with anyone. If you did not start a worker registration, you can ignore this email.',
          tone: 'neutral',
        },
      ],
      footerNote: 'You received this email because a worker registration was started with this address.',
    }),
  },
  {
    key: 'workforce.newWorker',
    name: 'New worker registered (staff alert)',
    category: 'Workforce',
    description: 'Notifies the fellowship inbox and the selected team leaders that a worker registered.',
    trigger: 'A worker completes registration',
    audience: 'Fellowship inbox + team leaders (BCC)',
    format: 'html',
    variables: [
      { key: 'fullName', description: 'Worker full name', sample: 'Grace Adeyemi' },
      { key: 'dashboardUrl', description: 'Workers review link', sample: 'https://eccffamily.org/dashboard/workers' },
    ],
    sampleDetails: [
      { label: 'Full name', value: 'Grace Adeyemi' },
      { label: 'Email address', value: 'grace@example.com' },
      { label: 'Phone number', value: '+234 800 000 0000' },
      { label: 'Hall & room', value: 'Hall 1, Room 12' },
      { label: 'Operational teams', value: 'Media Team, Prayer Team', accent: true },
      { label: 'Team leaders notified', value: 'Bro. Daniel Okoro' },
      { label: 'Executive application', value: 'None (General Worker)', muted: true },
    ],
    defaults: base({
      subject: '[ECCF Workforce] New Worker Registered: {{fullName}}',
      preheader: '{{fullName}} has just completed worker registration.',
      eyebrow: 'Workforce intake',
      title: 'A new worker has registered',
      blocks: [
        {
          style: 'paragraph',
          text: '<strong>{{fullName}}</strong> has just completed registration on the ECCF workforce platform. Here is the summary on record.',
        },
        { style: 'details' },
        {
          style: 'paragraph',
          text: 'If you lead one of these teams, please review the worker and verify their membership in <strong>Workers</strong>.',
        },
        { style: 'button', text: 'Review &amp; verify in the Exco dashboard', href: '{{dashboardUrl}}' },
      ],
      footerNote: 'You received this notification because you manage worker intake for the fellowship or lead one of the selected teams.',
    }),
  },
  {
    key: 'workforce.teamUpdate',
    name: 'Worker team update (staff alert)',
    category: 'Workforce',
    description: 'Notifies the fellowship inbox and team leaders when a worker changes their teams.',
    trigger: 'A registered worker updates their operational teams',
    audience: 'Fellowship inbox + team leaders (BCC)',
    format: 'html',
    variables: [
      { key: 'fullName', description: 'Worker full name', sample: 'Grace Adeyemi' },
      { key: 'dashboardUrl', description: 'Workers review link', sample: 'https://eccffamily.org/dashboard/workers' },
    ],
    sampleDetails: [
      { label: 'Full name', value: 'Grace Adeyemi' },
      { label: 'Email address', value: 'grace@example.com' },
      { label: 'Operational teams', value: 'Media Team', accent: true },
      { label: 'Team leaders notified', value: 'Bro. Daniel Okoro' },
    ],
    defaults: base({
      subject: '[ECCF Workforce] Worker Team Update: {{fullName}}',
      preheader: '{{fullName}} has updated their operational teams.',
      eyebrow: 'Workforce update',
      title: 'Worker teams updated',
      blocks: [
        {
          style: 'paragraph',
          text: '<strong>{{fullName}}</strong> has updated their operational teams on the ECCF workforce platform. New team memberships are pending review.',
        },
        { style: 'details' },
        {
          style: 'paragraph',
          text: 'If you lead one of these teams, please review the worker and verify their membership in <strong>Workers</strong>.',
        },
        { style: 'button', text: 'Review &amp; verify in the Exco dashboard', href: '{{dashboardUrl}}' },
      ],
      footerNote: 'You received this notification because you manage worker intake for the fellowship or lead one of the selected teams.',
    }),
  },
  {
    key: 'workforce.registrationReceived',
    name: 'Registration received (worker)',
    category: 'Workforce',
    description: 'Acknowledges a submitted registration and explains what happens next.',
    trigger: 'A worker completes registration',
    audience: 'The registrant',
    format: 'html',
    variables: [{ key: 'firstName', description: 'Display name', sample: 'Grace' }],
    sampleDetails: [
      { label: 'Operational teams', value: 'Media Team', accent: true },
      { label: 'Campus residence', value: 'Hall 1, Room 12' },
      { label: 'Registered email', value: 'grace@example.com' },
      { label: 'Phone number', value: '+234 800 000 0000' },
    ],
    defaults: base({
      subject: 'Workforce Registration Received — {{firstName}}',
      preheader: 'We received your workforce registration, {{firstName}}. Your Team Leader(s) will review your request.',
      eyebrow: 'Workforce · Application Received',
      title: 'Registration Received, {{firstName}}!',
      blocks: [
        {
          style: 'paragraph',
          text: 'Thank you for submitting your workforce registration with the <strong>Edo State University Christian Campus Fellowship</strong>. Your registration details have been received and forwarded to your Team Leader(s) for review.',
        },
        { style: 'sectionTitle', text: 'Your registration summary' },
        { style: 'details' },
        { style: 'sectionTitle', text: 'What happens next?' },
        {
          style: 'list',
          text: '<strong>Team Lead Review:</strong> Your Team Leader(s) have received your request and will review your membership on their leadership portal.\n<strong>No Sign-in Required:</strong> You do not need to sign in or take any extra action right now.\n<strong>Official Welcome:</strong> Once verified by your Team Lead(s), you will receive an official welcome email confirming your active workforce membership.',
        },
        { style: 'divider' },
        {
          style: 'paragraph',
          text: 'If you need to update your contact details or campus residence in the future, you can do so anytime using the self-service update on the registration portal.',
        },
      ],
      signatureName: 'ECCF Workforce Office',
      signatureRole: 'Edo State University Christian Campus Fellowship',
      footerNote: 'You received this email because you submitted a worker registration with the fellowship.',
    }),
  },
  {
    key: 'workforce.welcome',
    name: 'Worker welcome',
    category: 'Workforce',
    description: 'Sent once a worker membership is verified, with next steps and self-service tips.',
    trigger: 'A team leader verifies the worker',
    audience: 'The verified worker',
    format: 'html',
    variables: [
      { key: 'firstName', description: 'Display name', sample: 'Grace' },
      { key: 'registerUrl', description: 'Registration portal link', sample: 'https://eccffamily.org/register' },
    ],
    sampleDetails: [
      { label: 'Operational teams', value: 'Media Team', accent: true },
      { label: 'Campus residence', value: 'Hall 1, Room 12' },
      { label: 'Registered email', value: 'grace@example.com' },
      { label: 'Phone number', value: '+234 800 000 0000' },
    ],
    defaults: base({
      subject: 'Welcome to the ECCF Workforce Platform, {{firstName}}!',
      preheader: 'Your worker profile is active. Here is what you can do next, {{firstName}}.',
      eyebrow: 'Workforce · Welcome',
      title: 'Welcome to the workforce family, {{firstName}}!',
      blocks: [
        {
          style: 'paragraph',
          text: 'It is a joy to welcome you into the workforce family of the <strong>Edo State University Christian Campus Fellowship</strong>! Your membership has been reviewed and verified by your Team Leader(s). Thank you for making yourself available for service in God&rsquo;s house.',
        },
        { style: 'sectionTitle', text: 'Your registered details' },
        { style: 'details' },
        { style: 'sectionTitle', text: 'What you can do on the platform' },
        {
          style: 'list',
          text: '<strong>Keep Your Info Current:</strong> Moved to a new room or changed your phone number? Update your details anytime so the fellowship stays connected with you.\n<strong>Update your assigned Team(s) for each session.</strong>\n<strong>Upload and Update a decent and clear picture of yourself.</strong> This enables us to design a birthday flyer and celebrate with you on your Birthday.\n<strong>Membership Verification:</strong> Your team leader(s) will verify your active membership on the leadership portal.',
        },
        { style: 'divider' },
        { style: 'sectionTitle', text: 'How to update your information anytime' },
        {
          style: 'paragraph',
          text: 'You do not need to register from scratch when your details change. Follow these quick steps:',
        },
        {
          style: 'list',
          text: 'Go to the registration portal at <a href="{{registerUrl}}" style="color:#0077cc;font-weight:600;text-decoration:underline;">{{registerUrl}}</a>.\nEnter your registered phone number or email address in Step 1.\nThe platform will recognise your profile and send a secure 6-digit confirmation code to this email address.\nEnter the code to unlock self-service editing. You can then update your photo, assigned teams, or room number in seconds.',
        },
        { style: 'button', text: 'Open the workforce portal', href: '{{registerUrl}}' },
      ],
      signatureName: 'ECCF Workforce Office',
      signatureRole: 'Edo State University Christian Campus Fellowship',
      footerNote: 'You received this email because you completed worker registration with the fellowship.',
    }),
  },

  /* ------------------------------------------------------------------ */
  /* Leadership                                                          */
  /* ------------------------------------------------------------------ */
  {
    key: 'leadership.appointment',
    name: 'Executive appointment',
    category: 'Leadership',
    description: 'Official appointment notice with dashboard access guidance.',
    trigger: 'An executive appointment is recorded',
    audience: 'The appointed leader',
    format: 'html',
    variables: [
      { key: 'recipientName', description: 'Leader name', sample: 'Daniel Okoro' },
      { key: 'positionTitle', description: 'Appointed office', sample: 'Prayer Coordinator' },
      { key: 'dashboardUrl', description: 'Dashboard link', sample: 'https://eccffamily.org/dashboard' },
    ],
    sampleDetails: [
      { label: 'Appointed Office', value: 'Prayer Coordinator', accent: true },
      { label: 'Leadership Division', value: 'CSGB Christian Student Governing Board' },
      { label: 'Designation / Rank', value: 'Executive Officer' },
      { label: 'Registered Email', value: 'daniel@example.com', muted: true },
    ],
    defaults: base({
      subject: 'Your Executive Appointment: {{positionTitle}} · ECCF Leadership',
      preheader: 'Official appointment as {{positionTitle}}. Access your ECCF dashboard.',
      eyebrow: 'Official Appointment · Leadership Access',
      title: 'Executive Council Appointment',
      blocks: [
        { style: 'paragraph', text: 'Dear <strong>{{recipientName}}</strong>,' },
        {
          style: 'paragraph',
          text: 'Congratulations on your appointment to the <strong>Executive Leadership Council</strong> of the <strong>Edo State University Christian Campus Fellowship (ECCF)</strong>. You have been appointed to serve in the following ministerial capacity:',
        },
        { style: 'details' },
        { style: 'sectionTitle', text: 'Accessing Your Leadership Dashboard' },
        {
          style: 'paragraph',
          text: 'As an appointed leader, you now have access to the fellowship’s executive dashboard. From this console, you can manage attendance, view your workforce roster, coordinate departmental operations, and access fellowship leadership resources.',
        },
        { style: 'button', text: 'Access Your Leadership Dashboard', href: '{{dashboardUrl}}' },
        {
          style: 'notice',
          title: 'Quick Sign-In Guide',
          text: '1. Click the button above to navigate to your dashboard.<br />2. Sign in using your registered email address.<br />3. If you have not created a password yet, simply select passwordless sign-in or request a secure magic code sent to this email address.<br />4. Upon signing in, your executive tools and departmental permissions will be active immediately.',
          tone: 'info',
        },
        {
          style: 'paragraph',
          text: 'May the Lord grant you wisdom, grace, and divine strength as you shepherd and lead His people in this dispensation.<br /><br /><em>"Moreover it is required in stewards, that a man be found faithful." — 1 Corinthians 4:2</em>',
        },
      ],
      signatureName: 'Executive Shepherd & Governing Board',
      signatureRole: 'Edo State University Christian Campus Fellowship',
      footerNote: 'This official leadership appointment notification was sent to the appointed leader.',
    }),
  },
  {
    key: 'leadership.invitation',
    name: 'Reserved appointment invitation',
    category: 'Leadership',
    description: 'Sent when a leader is appointed but has not registered yet; asks them to register with the reserved email.',
    trigger: 'An appointment exists for an unregistered email',
    audience: 'The appointee',
    format: 'html',
    variables: [
      { key: 'recipientName', description: 'Leader name', sample: 'Daniel Okoro' },
      { key: 'positionTitle', description: 'Appointed office', sample: 'Prayer Coordinator' },
      { key: 'reservedEmail', description: 'Reserved email address', sample: 'daniel@example.com' },
      { key: 'registerUrl', description: 'Registration link', sample: 'https://eccffamily.org/register' },
    ],
    sampleDetails: [
      { label: 'Appointed Office', value: 'Prayer Coordinator', accent: true },
      { label: 'Leadership Division', value: 'CSGB Christian Student Governing Board' },
      { label: 'Designation / Rank', value: 'Executive Officer' },
      { label: 'Reserved Email', value: 'daniel@example.com', muted: true },
    ],
    defaults: base({
      subject: 'Your Reserved Leadership Appointment: {{positionTitle}} · ECCF',
      preheader: 'Register with {{reservedEmail}} to activate your appointment as {{positionTitle}}.',
      eyebrow: 'Reserved Appointment · Registration Required',
      title: 'Your Leadership Appointment Is Reserved',
      blocks: [
        { style: 'paragraph', text: 'Dear <strong>{{recipientName}}</strong>,' },
        {
          style: 'paragraph',
          text: 'You have been appointed to the <strong>Executive Leadership Council</strong> of the <strong>Edo State University Christian Campus Fellowship (ECCF)</strong>. You have been appointed to serve in the following ministerial capacity:',
        },
        { style: 'details' },
        { style: 'sectionTitle', text: 'Activating Your Appointment' },
        {
          style: 'paragraph',
          text: 'Your office is already reserved for you, but it cannot be activated until you register as a worker. Register with <strong>{{reservedEmail}}</strong> — using this exact email address is what links your reserved appointment to your new worker profile.',
        },
        { style: 'button', text: 'Register to Activate Your Appointment', href: '{{registerUrl}}' },
        {
          style: 'notice',
          title: 'Three Quick Steps',
          text: '1. Click the button above and complete the worker registration form.<br />2. Use <strong>{{reservedEmail}}</strong> as your email address — the appointment is matched to it.<br />3. Once registration is confirmed, sign in at the dashboard and your executive tools will be active.',
          tone: 'info',
        },
        {
          style: 'paragraph',
          text: 'May the Lord grant you wisdom, grace, and divine strength as you shepherd and lead His people in this dispensation.<br /><br /><em>"Moreover it is required in stewards, that a man be found faithful." — 1 Corinthians 4:2</em>',
        },
      ],
      signatureName: 'Executive Shepherd & Governing Board',
      signatureRole: 'Edo State University Christian Campus Fellowship',
      footerNote: 'This official leadership appointment notification was sent to the reserved email address.',
    }),
  },

  /* ------------------------------------------------------------------ */
  /* Bulletins                                                           */
  /* ------------------------------------------------------------------ */
  {
    key: 'bulletins.broadcast',
    name: 'Announcement bulletin',
    category: 'Bulletins',
    description: 'Broadcast of a published announcement to every active subscriber.',
    trigger: 'An announcement is broadcast (dashboard or webhook)',
    audience: 'Active subscribers',
    format: 'html',
    variables: [
      { key: 'title', description: 'Announcement title', sample: 'Midweek Prayer Night' },
      { key: 'category', description: 'Announcement category', sample: 'PRAYER' },
      { key: 'contentHtml', description: 'The announcement body (rich text)', sample: `<p style="margin:0 0 15px 0;font-family:${FONT_SANS};font-size:15px;line-height:1.72;color:#3d4c63;">Join us for a night of prayer and intercession as we seek the face of God for the campus, our academics and our families.</p>` },
      { key: 'updatesUrl', description: 'Updates page link', sample: 'https://eccffamily.org/updates' },
    ],
    sampleDetails: [
      { label: 'Date', value: 'Friday, 25 December 2026' },
      { label: 'Venue', value: 'NLT 5, Faculty of Law, ESUI' },
    ],
    defaults: base({
      subject: '[ECCF Bulletin] {{title}}',
      preheader: '{{title}}',
      eyebrow: 'Bulletin · {{category}}',
      title: '{{title}}',
      blocks: [
        { style: 'details' },
        { style: 'raw', text: '{{contentHtml}}' },
        { style: 'button', text: 'Read this bulletin online', href: '{{updatesUrl}}' },
      ],
      footerNote: 'You received this bulletin because you subscribed to fellowship updates on our website.',
    }),
  },
  {
    key: 'bulletins.subscriberWelcome',
    name: 'Subscriber welcome',
    category: 'Bulletins',
    description: 'Confirms a new bulletin subscriber and sets expectations.',
    trigger: 'Someone subscribes to fellowship updates',
    audience: 'The subscriber',
    format: 'html',
    variables: [
      { key: 'name', description: 'Subscriber name (optional)', sample: 'Grace' },
      { key: 'nameSuffix', description: '", Name" when a name is known, otherwise empty', sample: ', Grace' },
      { key: 'email', description: 'Subscriber email', sample: 'grace@example.com' },
      { key: 'updatesUrl', description: 'Updates page link', sample: 'https://eccffamily.org/updates' },
    ],
    defaults: base({
      subject: 'Welcome to ECCF Announcements & Bulletins',
      preheader: 'You are on the ECCF mailing list. Here is what to expect.',
      eyebrow: 'Bulletins · Welcome',
      title: 'Welcome to fellowship updates{{nameSuffix}}',
      blocks: [
        {
          style: 'paragraph',
          text: 'Grace and peace to you! You have successfully subscribed to receive announcements, weekly service bulletins, academic prayer alerts and special event notices from the Edo State University Christian Campus Fellowship.',
        },
        { style: 'sectionTitle', text: 'Our weekly gatherings' },
        {
          style: 'details',
          text: 'Venue | NLT 5, Faculty of Law, ESUI\nSunday | Worship Encounter · 08:00 AM\nWednesday | Bible Study · 04:50 PM',
        },
        {
          style: 'paragraph',
          text: 'Whenever a new announcement is posted by our executive team, a notification will arrive in this inbox so you never miss what God is doing on campus.',
        },
        { style: 'button', text: 'Read the latest bulletins', href: '{{updatesUrl}}' },
        {
          style: 'notice',
          title: 'No spam, ever',
          text: 'We only write when there is something worth sharing. Your address stays with the fellowship and is never sold or passed on.',
          tone: 'neutral',
        },
        {
          style: 'paragraph',
          text: '<em>&ldquo;Raising Spiritual Dynamites and Academic Giants.&rdquo;</em>',
        },
      ],
      footerNote: 'You received this email because {{email}} was subscribed to fellowship updates.',
    }),
  },

  /* ------------------------------------------------------------------ */
  /* Intake alerts (plain text)                                           */
  /* ------------------------------------------------------------------ */
  {
    key: 'intake.firstTimer',
    name: 'First-timer alert',
    category: 'Intake alerts',
    description: 'Pointer to the dashboard when a first-timer form is submitted.',
    trigger: 'First-timer form submitted',
    audience: 'Fellowship inbox',
    format: 'text',
    variables: [],
    defaults: base({
      subject: 'New first-timer form received',
      blocks: [
        { style: 'paragraph', text: 'A first-timer form was submitted. Sign in to the ECCF dashboard to review it.' },
      ],
    }),
  },
  {
    key: 'intake.welfare',
    name: 'Welfare request alert',
    category: 'Intake alerts',
    description: 'Pointer to the dashboard when a welfare request is submitted.',
    trigger: 'Welfare request submitted',
    audience: 'Fellowship inbox',
    format: 'text',
    variables: [],
    defaults: base({
      subject: 'New welfare request received',
      blocks: [
        { style: 'paragraph', text: 'A welfare request was submitted. Sign in to the ECCF dashboard to review it.' },
      ],
    }),
  },
  {
    key: 'intake.prayer',
    name: 'Prayer request alert',
    category: 'Intake alerts',
    description: 'Pointer to the dashboard when a prayer request is submitted.',
    trigger: 'Prayer request submitted',
    audience: 'Prayer leaders + fellowship inbox',
    format: 'text',
    variables: [],
    defaults: base({
      subject: 'New prayer request received',
      blocks: [
        { style: 'paragraph', text: 'A prayer request was submitted. Sign in to the ECCF dashboard to review it.' },
      ],
    }),
  },
]

export const MANAGED_EMAIL_MAP: Record<string, ManagedEmailDefinition> = Object.fromEntries(
  MANAGED_EMAILS.map((definition) => [definition.key, definition])
)

export function managedEmailDefinition(key: string): ManagedEmailDefinition | undefined {
  return MANAGED_EMAIL_MAP[key]
}

/** Sample variable values for the preview. */
export function sampleVariables(definition: ManagedEmailDefinition): Record<string, string> {
  const values: Record<string, string> = {}
  for (const variable of definition.variables) values[variable.key] = variable.sample
  values.siteUrl = DEFAULT_BRANDING.siteUrl
  return values
}
