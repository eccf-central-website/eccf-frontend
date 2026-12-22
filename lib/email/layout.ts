import 'server-only'

/**
 * Server-safe entry point for the ECCF email design system.
 * The pure rendering primitives live in render-core.ts so the dashboard
 * preview (client component) renders emails with the exact same code.
 */
export * from './render-core'
