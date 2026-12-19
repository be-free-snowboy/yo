import { Button, Card, StatusBanner, YoText, useTheme } from '@yo/ui'
import { useState } from 'react'
import { Alert, View } from 'react-native'
import { ErrorNotice } from '../../components/ErrorNotice'
import { Screen } from '../../components/Screen'
import { useYo } from '../../composition/YoProvider'
import { ko } from '../../copy/ko'
import { useAction } from '../../hooks/useAction'

/**
 * 백업 내보내기/가져오기 (spec "데이터 저장과 영속성"): the device database is the source of
 * truth (invariant 5), so the user keeps a JSON file in Files or a cloud drive. Import
 * replaces everything only after the file validates (a bad file changes nothing). API
 * keys are never in the file (invariant 1).
 */
export function BackupScreen() {
    const app = useYo()
    const theme = useTheme()
    const action = useAction()
    const [notice, setNotice] = useState<string | undefined>(undefined)

    const exportNow = () =>
        void action
            .run(() => app.exportBackup.execute({}))
            .then((done) => {
                if (done?.ok)
                    setNotice(ko.backup.exported(done.value.file.fileName))
            })
    const importNow = () =>
        void action
            .run(() => app.importBackup.execute())
            .then((done) => {
                if (done?.ok) setNotice(ko.backup.imported)
            })
    const confirmImport = () =>
        Alert.alert(ko.backup.import, ko.backup.importHint, [
            { text: ko.common.cancel, style: 'cancel' },
            {
                text: ko.backup.importConfirm,
                style: 'destructive',
                onPress: importNow,
            },
        ])

    return (
        <Screen testID="backup.screen">
            <YoText variant="body" tone="secondary">
                {ko.backup.subtitle}
            </YoText>
            {notice ? <StatusBanner tone="success" message={notice} /> : null}
            {action.error ? <ErrorNotice error={action.error} /> : null}
            <Card title={ko.backup.export}>
                <View style={{ gap: theme.spacing.md }}>
                    <YoText variant="subheadline" tone="secondary">
                        {ko.backup.exportHint}
                    </YoText>
                    <Button
                        title={ko.backup.export}
                        loading={action.pending}
                        onPress={exportNow}
                        testID="backup.export"
                    />
                </View>
            </Card>
            <Card title={ko.backup.import}>
                <View style={{ gap: theme.spacing.md }}>
                    <YoText variant="subheadline" tone="secondary">
                        {ko.backup.importHint}
                    </YoText>
                    <Button
                        title={ko.backup.import}
                        variant="gray"
                        disabled={action.pending}
                        onPress={confirmImport}
                        testID="backup.import"
                    />
                </View>
            </Card>
            <YoText variant="footnote" tone="tertiary">
                {ko.backup.keyNote}
            </YoText>
        </Screen>
    )
}
