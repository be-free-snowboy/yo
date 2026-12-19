import type { ReviewProposal } from '@yo/application'
import { stepUpFrames } from '@yo/application/testing'
import { LocalDate, type ExerciseId } from '@yo/domain'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Phone } from '../harness/phone'
import {
    activePlanOn,
    ex,
    exercisesOf,
    goalsOf,
    itemIds,
    ok,
    today,
} from '../harness/screens'
import { workout } from '../harness/workout'

/** Every reason and sentence a review shows, as one text. */
const wordsOf = (proposal: ReviewProposal) =>
    [
        ...proposal.review.diffs.map((d) => d.decision.reason),
        ...proposal.feedback.sentences,
        ...proposal.feedback.perExercise,
        proposal.plan.rationale ?? '',
        proposal.review.scheduleSuggestion?.reason ?? '',
    ].join('\n')

/**
 * P1 + P2 — a busy person whose life gets in the way, over seven weeks.
 *
 * The coach keeps leading: it shrinks the schedule to what they actually do (and keeps
 * that schedule when they edit a goal), follows their 설정 when the knee starts to hurt
 * and the chair is gone (without calling it pain), stops counting what they archive,
 * welcomes a new exercise next week, and after a month away starts again gently in the
 * week they come back — never asking them to review a string of empty weeks.
 */
describe('journey: a busy user (weeks 1–8)', () => {
    let phone: Phone
    let created: ExerciseId

    beforeAll(async () => {
        phone = await Phone.open({
            name: 'busy',
            date: '2026-12-07',
            time: '07:00',
        })
    })
    afterAll(async () => {
        await phone.close()
    })

    const finishWithSummary = async (sessionId: string) =>
        ok(
            await phone.app.workoutSummary.execute({
                sessionId: sessionId as never,
                painAfter: 0,
                rpe: 6,
            })
        )

    it('Mon 12-07 — onboarding: three days a week, step-ups taught to the camera', async () => {
        const first = ok(
            await phone.app.onboarding.execute({
                goal: 'fitness',
                availableDays: ['mon', 'wed', 'fri'],
                equipment: ['stepBox', 'mat', 'chair'],
                timeZone: 'Asia/Seoul',
            })
        )
        expect(first.plan.weekStart.toString()).toBe('2026-12-07')
        expect(first.plan.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        const trial = ok(
            await phone.app.motionTrial.execute({
                exerciseId: ex('step-up'),
                frames: stepUpFrames(5, phone.clock.now(), {
                    randomSeed: 21,
                    tailMs: 2000,
                }),
            })
        )
        ok(
            await phone.app.saveMotionTemplate.execute({
                exerciseId: ex('step-up'),
                draft: trial.draftToSave!,
            })
        )
        const screen = await today(phone)
        expect(screen.items.map((i) => [i.exerciseId, i.sets, i.mode])).toEqual(
            [
                ['ex.step-up', 3, 'camera'],
                ['ex.sit-to-stand', 2, 'manual'],
                ['ex.glute-bridge', 2, 'manual'],
                ['ex.bird-dog', 2, 'timer'],
                ['ex.incline-push-up', 3, 'manual'],
            ]
        )
        // Monday passes without a workout.
    })

    it('Wed 12-09 — the one workout of the week', async () => {
        phone.at('2026-12-09', '21:30')
        const record = await workout(phone, { cameraAvailable: true })
        expect(record.view.finished).toMatchObject({
            completedSets: 12,
            metSets: 12,
        })
        const stored = (await phone.stored.sessions.get(record.sessionId))!
        expect(
            stored.setLogs
                .filter((l) => l.exerciseId === 'ex.step-up')
                .map((l) => [l.countedBy, l.achieved])
        ).toEqual([
            ['camera', 15],
            ['camera', 15],
            ['camera', 15],
        ])
        await finishWithSummary(record.sessionId)
        // Friday passes too.
        phone.at('2026-12-11', '22:00')
        expect((await today(phone)).weekRings).toMatchObject({
            plannedDays: 3,
            trainedDays: 1,
        })
    })

    it('Sun 12-13 — review: fewer days; the schedule survives a goal edit', async () => {
        phone.at('2026-12-13', '20:00')
        const loaded = ok(await phone.app.prepareReview.execute())
        // One trained day, but the suggestion never goes below two days a week.
        expect(loaded.review.scheduleSuggestion).toEqual({
            fromDays: 3,
            toDays: 2,
            days: ['mon', 'wed'],
            reason: '주 3일 대신 2일로 줄일까요?',
        })
        // Too few days: goals stay, the schedule comes first.
        for (const diff of loaded.review.diffs)
            expect(diff.decision.reason, diff.name).toBe(
                '운동한 날이 적어서 목표는 그대로 두고 일정을 먼저 맞춰요.'
            )
        const taken = ok(
            await phone.app.applyScheduleSuggestion.execute(loaded)
        )
        expect(taken.plan.plannedDays()).toEqual(['mon', 'wed'])

        // 고치기: a shorter bird dog from next week; the screen reloads the review and,
        // the schedule having been taken, applies it again (trial #5, P13).
        ok(
            await phone.app.editGoal.execute({
                exerciseId: ex('bird-dog'),
                sets: 2,
                target: { type: 'time', seconds: 30 },
                effectiveFrom: LocalDate.of('2026-12-14'),
            })
        )
        const reloaded = ok(await phone.app.prepareReview.execute())
        expect(reloaded.review.scheduleSuggestion?.days).toEqual(['mon', 'wed'])
        const birdDog = reloaded.review.diffs.find(
            (d) => d.exerciseId === 'ex.bird-dog'
        )!
        expect(birdDog.decision).toMatchObject({
            ruleId: 'user-edit',
            reason: '직접 바꾼 목표를 그대로 써요.',
        })
        const retaken = ok(
            await phone.app.applyScheduleSuggestion.execute(reloaded)
        )
        ok(await phone.app.acceptReview.execute(retaken))

        const week2 = (await activePlanOn(phone, '2026-12-14'))!
        expect(week2.plannedDays()).toEqual(['mon', 'wed'])
        expect((await goalsOf(phone, week2)).get(ex('bird-dog'))).toMatchObject(
            {
                source: 'user',
                target: { type: 'time', seconds: 30 },
            }
        )
    })

    it('Week 2 — Monday and Wednesday on the new schedule, with the edited goal', async () => {
        for (const date of ['2026-12-14', '2026-12-16']) {
            phone.at(date, '21:30')
            const screen = await today(phone)
            expect(
                screen.items.find((i) => i.exerciseId === 'ex.bird-dog')?.target
            ).toEqual({ type: 'time', seconds: 30 })
            const record = await workout(phone, { cameraAvailable: true })
            expect(record.view.finished?.metSets).toBe(12)
            await finishWithSummary(record.sessionId)
        }
        expect(ok(await phone.app.weekReport.execute()).rings).toMatchObject({
            plannedDays: 2,
            trainedDays: 2,
            plannedSets: 24,
            completedSets: 24,
        })
    })

    it('Sat 12-19 — 설정: a sore knee and no more chair; the next review follows, without pain words', async () => {
        phone.at('2026-12-19', '10:00')
        ok(
            await phone.app.updatePreferences.execute({
                soreAreas: ['knee'],
                equipment: ['stepBox', 'mat'],
            })
        )
        phone.at('2026-12-20', '20:00')
        const proposal = ok(await phone.app.prepareReview.execute())
        const decisions = Object.fromEntries(
            proposal.review.diffs.map((d) => [
                d.exerciseId,
                [d.decision.ruleId, d.decision.action, d.decision.reason],
            ])
        )
        expect(decisions).toMatchObject({
            'ex.step-up': [
                'sore-area',
                'remove',
                '무릎에 부담이 커서 다음 주 계획에서 빼요.',
            ],
            'ex.sit-to-stand': [
                'sore-area',
                'remove',
                '무릎에 부담이 커서 다음 주 계획에서 빼요.',
            ],
            'ex.incline-push-up': [
                'equipment',
                'remove',
                '필요한 도구가 없어서 다음 주 계획에서 빼요.',
            ],
            'ex.bird-dog': ['increase', 'increase', '2세트 모두 채웠어요.'],
        })
        expect(proposal.feedback.perExercise).toEqual(
            expect.arrayContaining([
                '스텝업: 목표 달성, 다음 주 무릎 부담으로 빠짐',
                '인클라인 푸시업: 목표 달성, 다음 주 도구가 없어 빠짐',
            ])
        )
        expect(wordsOf(proposal)).not.toContain('통증')
        ok(await phone.app.acceptReview.execute(proposal))
        const week3 = (await activePlanOn(phone, '2026-12-21'))!
        // The taken schedule still holds a week later.
        expect(week3.plannedDays()).toEqual(['mon', 'wed'])
        expect(await exercisesOf(phone, week3)).toEqual([
            'ex.bird-dog',
            'ex.glute-bridge',
        ])
    })

    it('Wed 12-23 — archives the glute bridge before the workout: the rings stop counting it from today', async () => {
        // Monday's workout still has the glute bridge.
        phone.at('2026-12-21', '21:30')
        const monday = await workout(phone, { cameraAvailable: true })
        expect(monday.view.finished?.completedSets).toBe(4)
        await finishWithSummary(monday.sessionId)
        phone.at('2026-12-23', '07:00')
        const lastWeek = LocalDate.of('2026-12-14')
        const lastWeekBefore = ok(
            await phone.app.weekReport.execute({ weekStart: lastWeek })
        ).rings
        expect((await today(phone)).dayRings.plannedSets).toBe(4)
        ok(
            await phone.app.archiveExercise.execute({
                exerciseId: ex('glute-bridge'),
            })
        )
        const screen = await today(phone)
        expect(itemIds(screen)).toEqual(['ex.bird-dog'])
        expect(screen.dayRings.plannedSets).toBe(2)
        // Monday's logged glute bridge still counts; Wednesday's no longer does.
        expect(screen.weekRings?.plannedSets).toBe(6)
        expect(
            ok(await phone.app.exercises.execute()).map((e) => e.exercise.id)
        ).not.toContain('ex.glute-bridge')
        // The week it was done in keeps its score.
        expect(
            ok(await phone.app.weekReport.execute({ weekStart: lastWeek }))
                .rings
        ).toEqual(lastWeekBefore)

        const record = await workout(phone, { cameraAvailable: true })
        expect(record.view.finished).toMatchObject({
            completedSets: 2,
            plannedSets: 2,
        })
        await finishWithSummary(record.sessionId)
        expect(ok(await phone.app.weekReport.execute()).rings).toMatchObject({
            plannedSets: 6,
            completedSets: 6,
            volume: 1,
        })
        const month = ok(await phone.app.monthCalendar.execute())
        const row = month.weeks.find(
            (w) => w.weekStart.toString() === '2026-12-21'
        )!
        expect(row.rings).toMatchObject({ plannedSets: 6, completedSets: 6 })
    })

    it('Thu 12-24 — registers a towel row; it joins next week, not this one', async () => {
        phone.at('2026-12-24', '12:00')
        const made = ok(
            await phone.app.createExercise.execute({
                name: '수건 로우',
                icon: 'figure.strengthtraining.traditional',
                modality: 'strength',
                muscles: [{ group: 'upperBack', weight: 1 }],
                goal: { sets: 2, seconds: 40, restSec: 30 },
            })
        )
        created = made.exercise.id
        // Not dropped into this week's plan.
        const week3 = (await activePlanOn(phone, '2026-12-21'))!
        expect(await exercisesOf(phone, week3)).not.toContain(created)

        phone.at('2026-12-27', '20:00')
        const proposal = ok(await phone.app.prepareReview.execute())
        const added = proposal.review.diffs.find(
            (d) => d.exerciseId === created
        )
        expect(added?.decision).toMatchObject({
            ruleId: 'added',
            action: 'add',
            reason: '새로 등록한 운동을 다음 주부터 넣어요.',
        })
        expect(
            proposal.review.diffs.find(
                (d) => d.exerciseId === 'ex.glute-bridge'
            )?.decision
        ).toMatchObject({
            ruleId: 'archived',
            reason: '보관한 운동이라 다음 주 계획에서 빼요.',
        })
        expect(proposal.feedback.perExercise).toContain(
            '수건 로우: 새로 등록한 운동, 다음 주부터 시작'
        )
        ok(await phone.app.acceptReview.execute(proposal))
        const week4 = (await activePlanOn(phone, '2026-12-28'))!
        expect(week4.plannedDays()).toEqual(['mon', 'wed'])
        expect(await exercisesOf(phone, week4)).toEqual(
            ['ex.bird-dog', created].toSorted()
        )
    })

    it('Away four weeks; back on Mon 01-25: one review, the recovery dose, this week', async () => {
        // 12-28 … 01-24: no workout at all. The app is not opened.
        phone.at('2027-01-25', '08:00')
        const screen = await today(phone)
        expect(screen.reviewDue).toBe(true)
        expect(screen.items).toEqual([])
        const proposal = ok(await phone.app.prepareReview.execute())
        // The review is of the planned week they missed; the proposal is for now.
        expect(proposal.review.weekStart.toString()).toBe('2026-12-28')
        expect(proposal.weekStart.toString()).toBe('2027-01-25')
        expect(proposal.startsScheduleOn?.toString()).toBe('2027-01-25')
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed'])
        expect(proposal.plan.rationale).toBe(
            '다시 시작해요. 이번 주는 남은 날부터 해요.'
        )
        const bird = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.bird-dog'
        )!
        expect(bird.decision).toMatchObject({
            ruleId: 'long-break',
            reason: '오래 쉬었어요. 가볍게 다시 시작해요.',
        })
        expect(bird.before?.target).toEqual({ type: 'time', seconds: 35 })
        expect(bird.after?.target).toEqual({ type: 'time', seconds: 23 })
        expect(proposal.feedback.sentences).toContain(
            '오래 쉬었으니 버드독을 가볍게 다시 시작해요.'
        )
        expect(wordsOf(proposal)).not.toContain('통증')
        ok(await phone.app.acceptReview.execute(proposal))
        expect(
            (await activePlanOn(phone, '2027-01-25'))?.weekStart.toString()
        ).toBe('2027-01-25')
        // No string of empty weeks to review.
        expect((await today(phone)).reviewDue).toBe(false)
    })

    it('Wed 01-27 — the comeback workout at the recovery dose', async () => {
        phone.at('2027-01-27', '21:00')
        const screen = await today(phone)
        expect(screen.items.map((i) => [i.exerciseId, i.target])).toEqual([
            ['ex.bird-dog', { type: 'time', seconds: 23 }],
            // Never trained before the break: its first goal stands.
            [created, { type: 'time', seconds: 40 }],
        ])
        const record = await workout(phone, { cameraAvailable: true })
        expect(record.view.finished).toMatchObject({
            completedSets: 4,
            metSets: 4,
        })
        await finishWithSummary(record.sessionId)
        // Monday (the day back) passed without a workout.
        expect(ok(await phone.app.weekReport.execute()).rings).toMatchObject({
            plannedSets: 8,
            completedSets: 4,
            plannedDays: 2,
            trainedDays: 1,
        })
        const january = ok(
            await phone.app.monthCalendar.execute({
                anyDay: LocalDate.of('2027-01-10'),
            })
        )
        expect(
            january.weeks.map((row) => [
                row.weekStart.toString(),
                row.rings?.plannedSets ?? null,
                row.rings?.completedSets ?? null,
            ])
        ).toEqual([
            // The week they missed is shown as missed …
            ['2026-12-28', 8, 0],
            // … the weeks away had no plan, so nothing reads as failed …
            ['2027-01-04', null, null],
            ['2027-01-11', null, null],
            ['2027-01-18', null, null],
            // … and the week back shows Wednesday done.
            ['2027-01-25', 8, 4],
        ])
    })
})
