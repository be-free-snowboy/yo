import {
    HttpTransportError,
    type HttpClient,
    type HttpRequest,
    type HttpResponse,
} from '@yo/ai'

/** React Native's `fetch` options (its `AbortSignal` type differs from Node's typings). */
type FetchInit = NonNullable<Parameters<typeof fetch>[1]>

/**
 * `@yo/ai`'s `HttpClient` over the platform `fetch`: every HTTP status resolves; only a
 * request that produced no response rejects, with `HttpTransportError` (`timeout` after
 * `request.timeoutMs` through an `AbortController`, `network` otherwise).
 */
export class FetchHttpClient implements HttpClient {
    constructor(private readonly fetchImpl: typeof fetch = fetch) {}

    async request(request: HttpRequest): Promise<HttpResponse> {
        const controller = new AbortController()
        let timedOut = false
        const timer = setTimeout(() => {
            timedOut = true
            controller.abort()
        }, request.timeoutMs)
        try {
            const response = await this.fetchImpl(request.url, {
                method: request.method,
                headers: { ...request.headers },
                ...(request.body !== undefined ? { body: request.body } : {}),
                // Same runtime object; only the two declaration files disagree.
                signal: controller.signal as unknown as FetchInit['signal'],
            })
            const headers: Record<string, string> = {}
            response.headers.forEach((value, name) => {
                headers[name.toLowerCase()] = value
            })
            return {
                status: response.status,
                headers,
                text: await response.text(),
            }
        } catch {
            throw new HttpTransportError(timedOut ? 'timeout' : 'network')
        } finally {
            clearTimeout(timer)
        }
    }
}

/** `Sleeper` on the platform timer (retry backoff). */
export class TimerSleeper {
    sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms))
    }
}
