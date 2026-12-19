import {
    AI_PROVIDERS,
    type AiConnection,
    type AiProvider,
} from '@yo/application'
import { ANTHROPIC_DEFAULT_MODEL } from '@yo/ai'
import { Result } from '@yo/domain'
import {
    Button,
    Card,
    SegmentedControl,
    StatusBanner,
    YoText,
    useTheme,
} from '@yo/ui'
import { useState } from 'react'
import { View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { LoadingState } from '../../components/LoadingState'
import { Screen } from '../../components/Screen'
import { TextField } from '../../components/TextField'
import { useDevice, useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'
import { useQuery } from '../../hooks/useQuery'

/**
 * AI 연결 (spec "AI 루틴 설계와 연결 방식"): OpenRouter sign-in (OAuth PKCE — no key is
 * copied) or the user's own API key, which goes to the OS secure store only. AI only
 * places the rule engine's week and words the feedback; it can never raise a number.
 */
export function AiConnectionScreen() {
    const app = useYo()
    const query = useQuery(() => app.aiConnection.execute(), [app])
    if (query.status === 'loading') return <LoadingState />
    if (query.status === 'failed')
        return (
            <Screen>
                <ErrorNotice error={query.error} onRetry={query.reload} />
            </Screen>
        )
    return (
        <AiConnectionContent connection={query.value} reload={query.reload} />
    )
}

function AiConnectionContent({
    connection,
    reload,
}: {
    readonly connection: AiConnection
    readonly reload: () => void
}) {
    const app = useYo()
    const device = useDevice()
    const theme = useTheme()
    const action = useAction()
    const [provider, setProvider] = useState<AiProvider>('anthropic')
    const [apiKey, setApiKey] = useState('')
    const [model, setModel] = useState('')
    const [routerModel, setRouterModel] = useState('')

    const saveKey = () =>
        void action
            .run(() =>
                app.saveAiApiKey.execute({
                    provider,
                    apiKey,
                    ...(model.trim() ? { model } : {}),
                })
            )
            .then((done) => {
                if (done?.ok) {
                    setApiKey('')
                    reload()
                }
            })
    const connectOpenRouter = () => {
        const flow = app.connectOpenRouter
        if (!flow) return
        void action
            .run(async () => {
                const started = await flow.start()
                if (!started.ok) return Result.err(started.error)
                const redirect = await device.signIn(started.value.authorizeUrl)
                if (!redirect) return app.aiConnection.execute()
                return flow.complete({ ...redirect, model: routerModel })
            })
            .then(reload)
    }
    const disconnect = () =>
        void action.run(() => app.disconnectAi.execute()).then(reload)

    return (
        <Screen testID="ai.screen">
            <YoText variant="body" tone="secondary">
                {ko.ai.subtitle}
            </YoText>
            {action.error ? <ErrorNotice error={action.error} /> : null}
            {connection.connected && connection.provider ? (
                <Card title={ko.ai.connected} testID="ai.connected">
                    <View style={{ gap: theme.spacing.md }}>
                        <YoText variant="title3">
                            {`${ko.ai.providers[connection.provider]}${connection.model ? ` · ${connection.model}` : ''}`}
                        </YoText>
                        <Button
                            title={ko.ai.disconnect}
                            variant="gray"
                            loading={action.pending}
                            onPress={disconnect}
                            testID="ai.disconnect"
                        />
                    </View>
                </Card>
            ) : (
                <>
                    <StatusBanner tone="info" message={ko.ai.notConnected} />
                    {app.connectOpenRouter ? (
                        <Card title={ko.ai.openRouter}>
                            <View style={{ gap: theme.spacing.md }}>
                                <YoText variant="subheadline" tone="secondary">
                                    {ko.ai.openRouterHint}
                                </YoText>
                                <TextField
                                    label={ko.ai.openRouterModel}
                                    value={routerModel}
                                    onChangeText={setRouterModel}
                                    placeholder={ko.ai.modelPlaceholder('')}
                                    autoCapitalize="none"
                                    autoCorrect={false}
                                />
                                <Button
                                    title={ko.ai.openRouter}
                                    loading={action.pending}
                                    onPress={connectOpenRouter}
                                    testID="ai.openRouter"
                                />
                            </View>
                        </Card>
                    ) : null}
                    <Card title={ko.ai.apiKey}>
                        <View style={{ gap: theme.spacing.md }}>
                            <SegmentedControl<AiProvider>
                                accessibilityLabel={ko.ai.provider}
                                segments={AI_PROVIDERS.map((p) => ({
                                    value: p,
                                    label: ko.ai.providers[p],
                                }))}
                                value={provider}
                                onChange={setProvider}
                            />
                            <TextField
                                label={ko.ai.key}
                                value={apiKey}
                                onChangeText={setApiKey}
                                placeholder={ko.ai.keyPlaceholder}
                                secureTextEntry
                                autoCapitalize="none"
                                autoCorrect={false}
                                textContentType="password"
                                testID="ai.key"
                            />
                            <TextField
                                label={ko.ai.model}
                                value={model}
                                onChangeText={setModel}
                                placeholder={ko.ai.modelPlaceholder(
                                    provider === 'anthropic'
                                        ? ANTHROPIC_DEFAULT_MODEL
                                        : ''
                                )}
                                autoCapitalize="none"
                                autoCorrect={false}
                                testID="ai.model"
                            />
                            <Button
                                title={ko.ai.save}
                                loading={action.pending}
                                disabled={apiKey.trim().length === 0}
                                onPress={saveKey}
                                testID="ai.save"
                            />
                        </View>
                    </Card>
                </>
            )}
            <YoText variant="footnote" tone="tertiary">
                {`${ko.ai.privacy} ${ko.ai.keyNotInBackup} ${ko.ai.spendingLimit}`}
            </YoText>
        </Screen>
    )
}
