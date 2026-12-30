import { YoText, useTheme } from '@yo/ui'
import { TextInput, View, type TextInputProps } from 'react-native'

export interface TextFieldProps extends Pick<
    TextInputProps,
    | 'value'
    | 'onChangeText'
    | 'placeholder'
    | 'secureTextEntry'
    | 'autoCapitalize'
    | 'autoCorrect'
    | 'keyboardType'
    | 'textContentType'
    | 'testID'
    | 'maxLength'
> {
    readonly label: string
}

/**
 * A labelled single-line text field in the inset-grouped style (`@yo/ui` has no text
 * input yet). Honours Dynamic Type up to the body cap.
 */
export function TextField({ label, ...input }: TextFieldProps) {
    const theme = useTheme()
    const body = theme.typography.variants.body
    return (
        <View style={{ gap: theme.spacing.xs }}>
            <YoText variant="footnote" tone="secondary">
                {label}
            </YoText>
            <TextInput
                {...input}
                accessibilityLabel={label}
                placeholderTextColor={theme.colors.label.tertiary}
                maxFontSizeMultiplier={body.maxFontSizeMultiplier}
                style={{
                    minHeight: theme.touch.minTarget,
                    paddingHorizontal: theme.spacing.md,
                    borderRadius: theme.radii.md,
                    backgroundColor: theme.colors.surface,
                    color: theme.colors.label.primary,
                    fontSize: body.fontSize,
                }}
            />
        </View>
    )
}
