import { fireEvent, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import { renderUi } from '../../__tests__/render'
import {
    Card,
    EmptyState,
    InsetGroupedList,
    LargeTitleHeader,
    ListRow,
    ModalCard,
    Section,
} from '../layout'

describe('Card', () => {
    it('renders a titled static card', async () => {
        await renderUi(
            <Card title="활동" titleColor="#FA114F" padding={8} testID="card">
                <Text>본문</Text>
            </Card>
        )
        expect(screen.getByRole('header', { name: '활동' })).toBeOnTheScreen()
        expect(screen.getByText('본문')).toBeOnTheScreen()
    })

    it('becomes a button with onPress', async () => {
        const onPress = jest.fn()
        const { haptics } = await renderUi(
            <Card title="이번 주" onPress={onPress}>
                <Text>x</Text>
            </Card>
        )
        await fireEvent.press(screen.getByRole('button', { name: '이번 주' }))
        expect(onPress).toHaveBeenCalled()
        expect(haptics.events).toEqual([{ kind: 'impact', style: 'light' }])
    })
})

describe('InsetGroupedList and ListRow', () => {
    it('renders header, footer, rows and separators', async () => {
        const onPress = jest.fn()
        const onSwitch = jest.fn()
        const { haptics } = await renderUi(
            <InsetGroupedList
                header="운동"
                footer="다음 주부터 적용"
                separatorInset={60}
                testID="list"
            >
                <ListRow
                    title="운동 요일"
                    value="월 · 수"
                    icon={{ name: 'figure', color: '#30D158' }}
                    onPress={onPress}
                />
                <ListRow
                    title="음성 안내"
                    switchValue
                    onSwitchChange={onSwitch}
                    testID="voice"
                />
                <ListRow
                    title="스텝업"
                    subtitle="3세트"
                    accessory="checkmark"
                />
                {null}
            </InsetGroupedList>
        )
        expect(screen.getByRole('header', { name: '운동' })).toBeOnTheScreen()
        expect(screen.getByText('다음 주부터 적용')).toBeOnTheScreen()
        await fireEvent.press(
            screen.getByRole('button', { name: '운동 요일, 월 · 수' })
        )
        expect(onPress).toHaveBeenCalled()
        expect(haptics.events).toEqual([{ kind: 'selection' }])
        await fireEvent(
            screen.getByTestId('voice-switch'),
            'valueChange',
            false
        )
        expect(onSwitch).toHaveBeenCalledWith(false)
        expect(screen.getByLabelText('스텝업, 3세트')).toBeSelected()
    })

    it('supports destructive, disabled and custom trailing rows', async () => {
        const onPress = jest.fn()
        await renderUi(
            <Section>
                <ListRow
                    title="삭제"
                    destructive
                    onPress={onPress}
                    accessory="none"
                    disabled
                />
                <ListRow title="버전" trailing={<Text>1.0</Text>} />
                <ListRow title="스위치만" switchValue={false} />
            </Section>
        )
        const row = screen.getByRole('button', { name: '삭제' })
        expect(row).toBeDisabled()
        await fireEvent.press(row)
        expect(onPress).not.toHaveBeenCalled()
        expect(screen.getByText('1.0')).toBeOnTheScreen()
        await fireEvent(screen.getByLabelText('스위치만'), 'valueChange', true)
    })

    it('renders the pressed highlight', async () => {
        await renderUi(
            <ListRow title="눌림" onPress={jest.fn()} testID="row" />
        )
        await fireEvent(screen.getByTestId('row'), 'pressIn')
        expect(screen.getByTestId('row')).toBeOnTheScreen()
    })
})

describe('LargeTitleHeader', () => {
    it('renders eyebrow, title and trailing element', async () => {
        await renderUi(
            <LargeTitleHeader
                title="요약"
                eyebrow="12월 19일"
                trailing={<Text>프로필</Text>}
                testID="h"
            />
        )
        expect(screen.getByRole('header', { name: '요약' })).toBeOnTheScreen()
        expect(screen.getByText('12월 19일')).toBeOnTheScreen()
        expect(screen.getByText('프로필')).toBeOnTheScreen()
    })

    it('renders without an eyebrow', async () => {
        await renderUi(<LargeTitleHeader title="운동" />)
        expect(screen.getByText('운동')).toBeOnTheScreen()
    })
})

describe('EmptyState', () => {
    it('offers its action', async () => {
        const onAction = jest.fn()
        await renderUi(
            <EmptyState
                icon="figure"
                title="기록 없음"
                message="첫 운동을 해 보세요"
                actionLabel="시작"
                onAction={onAction}
                testID="e"
            />
        )
        await fireEvent.press(screen.getByRole('button', { name: '시작' }))
        expect(onAction).toHaveBeenCalled()
    })

    it('renders title only', async () => {
        await renderUi(<EmptyState title="비어 있음" actionLabel="숨김" />)
        expect(screen.queryByRole('button')).toBeNull()
    })
})

describe('ModalCard', () => {
    it('renders chrome and closes', async () => {
        const onClose = jest.fn()
        await renderUi(
            <ModalCard
                title="리뷰"
                onClose={onClose}
                footer={<Text>푸터</Text>}
                testID="m"
            >
                <Text>내용</Text>
            </ModalCard>
        )
        await fireEvent.press(screen.getByRole('button', { name: '닫기' }))
        expect(onClose).toHaveBeenCalled()
        expect(screen.getByText('푸터')).toBeOnTheScreen()
    })

    it('renders a bare container', async () => {
        await renderUi(
            <ModalCard grabber={false} trapsAccessibility>
                <Text>내용만</Text>
            </ModalCard>
        )
        expect(screen.getByText('내용만')).toBeOnTheScreen()
        expect(screen.queryByRole('header')).toBeNull()
    })

    it('renders a close button without a title', async () => {
        await renderUi(
            <ModalCard onClose={jest.fn()} closeLabel="Close">
                <Text>x</Text>
            </ModalCard>
        )
        expect(screen.getByRole('button', { name: 'Close' })).toBeOnTheScreen()
    })
})
