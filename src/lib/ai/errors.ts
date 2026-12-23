/**
 * Typed AI failures.
 *
 * Every AI call used to fail as a bare Error whose message was whatever the
 * transport said -- often a 2 KB JSON body -- and most call sites only sent it
 * to console.error. Each class here carries a short `message` written for a
 * toast or a run-log line, so the person running a batch can tell "no key"
 * from "out of quota" from "the model answered nonsense" without devtools.
 */

import { tr } from '../i18n';
import { AiProviderError } from './providers/types';

export type AiErrorCode = 'key_missing' | 'quota' | 'timeout' | 'cancelled' | 'response';

export class AiError extends Error {
    readonly code: AiErrorCode;
    /** HTTP status when the failure came from the API. */
    readonly status?: number;
    /** The raw detail (response body, finishReason...), for the console only. */
    readonly detail?: string;

    constructor(code: AiErrorCode, message: string, opts: { status?: number; detail?: string; cause?: unknown } = {}) {
        super(message);
        this.name = new.target.name;
        this.code = code;
        this.status = opts.status;
        this.detail = opts.detail;
        if (opts.cause !== undefined) (this as any).cause = opts.cause;
    }
}

export class AiKeyMissingError extends AiError {
    constructor() {
        super('key_missing', 'No Gemini API key is set');
    }
}

/** HTTP 429 / RESOURCE_EXHAUSTED, after the client's own retry. */
export class AiQuotaError extends AiError {
    constructor(detail?: string) {
        super('quota', 'Gemini quota or rate limit reached; try again in a minute', { status: 429, detail });
    }
}

export class AiTimeoutError extends AiError {
    constructor(timeoutMs: number) {
        super('timeout', `Gemini did not answer within ${Math.round(timeoutMs / 1000)}s`);
    }
}

export class AiCancelledError extends AiError {
    constructor() {
        super('cancelled', 'Cancelled by user');
    }
}

/**
 * The model answered, but not with something usable: a non-OK status other
 * than 429, a blocked prompt, a truncated or empty answer, or JSON that does
 * not parse.
 */
export class AiResponseError extends AiError {
    constructor(message: string, opts: { status?: number; detail?: string; cause?: unknown } = {}) {
        super('response', message, opts);
    }
}

export const isAiError = (err: unknown): err is AiError => err instanceof AiError;

export const isAiProviderError = (err: unknown): err is AiProviderError => err instanceof AiProviderError;

/** User-facing text for AiProviderError kinds, through tr(). */
export function providerErrorMessage(err: AiProviderError): string {
    switch (err.kind) {
        case 'auth':
            return tr('API key is invalid or unauthorized');
        case 'rate':
            return tr('Rate limit exceeded; try again in a minute');
        case 'cors':
            return tr('The browser blocked the call (CORS or network error)');
        case 'timeout':
            return tr('AI provider did not answer within the timeout');
        case 'bad_request':
            return err.message && !/^bad request/i.test(err.message) ? `${tr('Bad request')}: ${err.message}` : (err.message || tr('Bad request'));
        case 'config':
            return tr(err.message || 'Pick a model in Settings');
        case 'server':
        default: {
            const detail = err.message?.trim();
            if (err.status) {
                return detail && !/^(AI provider|Anthropic) server error/i.test(detail)
                    ? `${tr('AI provider server error')} (${err.status}): ${detail}`
                    : `${tr('AI provider server error')} (${err.status})`;
            }
            return detail ? tr(detail) : tr('AI provider server error');
        }
    }
}

/** A one-line message for any failure, typed or not, fit for a toast or log. */
export const aiErrorMessage = (err: unknown): string => {
    if (err instanceof AiProviderError) return providerErrorMessage(err);
    if (err instanceof AiError) return tr(err.message);
    if (err instanceof Error) return err.message || err.name;
    return String(err ?? 'Unknown error');
};

/** Classify raw Gemini HTTP/API failure messages without false-positive key errors on 429/503/404. */
export function classifyGeminiChatError(errors: readonly string[]): string {
    const cleaned = errors.map((e) => String(e || '').trim()).filter(Boolean);
    const knownMessages = [
        tr('Neural link credentials missing.'),
        tr('Neural Link Denied. Verify API credentials in settings.'),
        tr('Gemini rate limit or free-tier quota reached; try again in a minute.'),
        tr('Gemini servers are temporarily busy (503); try again in a moment.'),
        tr('Neural core unreachable.'),
    ];
    if (cleaned.length === 1 && knownMessages.includes(cleaned[0])) {
        return cleaned[0];
    }

    const joined = cleaned.join(' | ');
    if (/api_key_invalid|api key not valid|invalid api key|\bhttp 401\b|\bunauthorized\b|permission_denied|\bhttp 403\b/i.test(joined)) {
        return tr('Neural Link Denied. Verify API credentials in settings.');
    }
    if (/\bhttp 503\b|\bhttp 502\b|\bhttp 504\b|\bunavailable\b|high demand|overloaded/i.test(joined)) {
        return tr('Gemini servers are temporarily busy (503); try again in a moment.');
    }
    if (/\bhttp 429\b|resource_exhausted|quota|rate limit/i.test(joined)) {
        return tr('Gemini rate limit or free-tier quota reached; try again in a minute.');
    }
    return tr('Neural core unreachable.');
}

export { AiProviderError };

