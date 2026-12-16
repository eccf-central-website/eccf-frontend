import 'server-only'

/**
 * Gemini model configuration.
 *
 * Google retires model IDs on a fixed schedule: `gemini-2.5-flash` — the model
 * this project used for both theme extraction and audio transcription — was
 * shut down on 2026-12-01. Keeping the IDs in one place means a retirement is
 * a one-line change instead of a search across the codebase.
 *
 * Both values can be overridden without a code change:
 *   GEMINI_TEXT_MODEL        JSON/theme extraction (default: gemini-3.5-flash-lite)
 *   GEMINI_TRANSCRIBE_MODEL  audio transcription (default: gemini-transcribe-1)
 */
const DEFAULT_TEXT_MODEL = 'gemini-3.5-flash-lite'
const DEFAULT_TRANSCRIBE_MODEL = 'gemini-transcribe-1'

export function getGeminiTextModel(): string {
  return process.env.GEMINI_TEXT_MODEL?.trim() || DEFAULT_TEXT_MODEL
}

export function getGeminiTranscribeModel(): string {
  return process.env.GEMINI_TRANSCRIBE_MODEL?.trim() || DEFAULT_TRANSCRIBE_MODEL
}

export function geminiGenerateContentUrl(model: string): string {
  return `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`
}
