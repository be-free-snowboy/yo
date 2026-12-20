import { useRouter } from 'expo-router'
import { useEffect } from 'react'

/**
 * `yo://openrouter-callback`: the sign-in sheet (expo-web-browser) already hands the
 * redirect to the AI screen; when the OS also opens the deep link, leave at once.
 */
export default function OpenRouterCallback() {
    const router = useRouter()
    useEffect(() => {
        if (router.canGoBack()) router.back()
        else router.replace('/settings/ai')
    }, [router])
    return null
}
