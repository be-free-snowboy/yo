import { Redirect } from 'expo-router'

/** The app opens on 오늘. */
export default function Index() {
    return <Redirect href="/today" />
}
