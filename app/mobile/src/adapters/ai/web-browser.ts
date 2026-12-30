import { openAuthSessionAsync } from 'expo-web-browser'

/** expo-web-browser's auth session, narrowed to what Yo needs. */
export class WebBrowser {
    /** The final redirect URL, or `undefined` when cancelled or dismissed. */
    async authenticate(
        url: string,
        callbackUrl: string
    ): Promise<string | undefined> {
        const result = await openAuthSessionAsync(url, callbackUrl)
        return result.type === 'success' ? result.url : undefined
    }
}
