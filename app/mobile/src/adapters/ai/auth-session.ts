import { WebBrowser } from './web-browser'

/** The parameters the provider's redirect carried back to the app. */
export interface AuthRedirect {
    readonly code: string
    readonly state?: string
}

/**
 * The system sign-in sheet (ASWebAuthenticationSession / Custom Tabs). Opens
 * `authorizeUrl` and resolves with the callback's `code` and `state`, or `undefined`
 * when the user closed the sheet. The app never sees the user's password.
 */
export interface AuthSession {
    open(
        authorizeUrl: string,
        callbackUrl: string
    ): Promise<AuthRedirect | undefined>
}

export class ExpoAuthSession implements AuthSession {
    constructor(private readonly browser: WebBrowser = new WebBrowser()) {}

    async open(
        authorizeUrl: string,
        callbackUrl: string
    ): Promise<AuthRedirect | undefined> {
        const url = await this.browser.authenticate(authorizeUrl, callbackUrl)
        return url === undefined ? undefined : parseRedirect(url)
    }
}

/** Reads `code` and `state` from a callback URL; `undefined` without a code. */
export function parseRedirect(url: string): AuthRedirect | undefined {
    const query = url.split('?')[1]?.split('#')[0] ?? ''
    const params = new Map<string, string>()
    for (const pair of query.split('&')) {
        const [key, value = ''] = pair.split('=')
        if (key) params.set(decodeURIComponent(key), decodeURIComponent(value))
    }
    const code = params.get('code')
    if (!code) return undefined
    const state = params.get('state')
    return state !== undefined ? { code, state } : { code }
}
