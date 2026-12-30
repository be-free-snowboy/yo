import { LocalDate, Targets } from '@yo/domain'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { wallPushUpFrames } from '../harness/camera'
import { Phone } from '../harness/phone'
import {
    activePlanOn,
    answerMorningPain,
    ex,
    exercisesOf,
    goalsOf,
    itemIds,
    ok,
    today,
} from '../harness/screens'
import { play, settle, workout, type WorkoutRecord } from '../harness/workout'

/**
 * P3 — a rehabilitation user with a sore knee, three weeks and a day of real use.
 *
 * Yo's purpose (§0): a coach that keeps leading an ordinary person, safely, at home, and
 * is never silently wrong. For this person that means: nothing that loads the knee; the
 * camera counts without touching the phone; a killed app loses nothing; red pain stops
 * an exercise at once and brings it back only gently, with a reason; and the rings tell
 * the truth about what was done.
 */
describe('journey: a rehab user with a sore knee (weeks 1–3)', () => {
    let phone: Phone
    const GOOD = { sleep: 1, fatigue: 1, pain: 1 } as const
    const start = { cameraAvailable: true, readiness: GOOD } as const
    const workouts: WorkoutRecord[] = []

    beforeAll(async () => {
        phone = await Phone.open({
            name: 'rehab',
            date: '2026-12-02',
            time: '19:00',
        })
    })
    afterAll(async () => {
        await phone.close()
    })

    const summary = async (record: WorkoutRecord, painAfter: number, rpe = 5) =>
        ok(
            await phone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter,
                rpe,
            }),
            'summary'
        )

    it('Wed 12-02 — onboarding needs the medical notice; the first week spares the knee', async () => {
        const answers = {
            goal: 'rehab',
            availableDays: ['mon', 'wed', 'fri', 'sat'],
            equipment: ['mat', 'wall'],
            soreAreas: ['knee'],
            timeZone: 'Asia/Seoul',
        } as const
        const refused = await phone.app.onboarding.execute(answers)
        expect(!refused.ok && refused.error.code).toBe(
            'onboarding.medical_notice_required'
        )
        expect(await phone.stored.profile.get()).toBeUndefined()

        const first = ok(
            await phone.app.onboarding.execute({
                ...answers,
                medicalNoticeAccepted: true,
            })
        )
        expect(
            (await phone.stored.profile.get())?.medicalNoticeAcceptedAt
        ).toBe(phone.clock.now())
        // The first week starts today, on the days left in it, two days apart.
        expect(first.plan.weekStart.toString()).toBe('2026-11-30')
        expect(first.plan.plannedDays()).toEqual(['wed', 'fri'])
        for (const e of await phone.stored.exercises.list())
            expect(e.loads, e.name).not.toContain('knee')

        const screen = await today(phone)
        expect(itemIds(screen)).toEqual([
            'ex.march',
            'ex.glute-bridge',
            'ex.bird-dog',
            'ex.wall-push-up',
        ])
        expect(screen.items.map((i) => i.sets)).toEqual([1, 1, 1, 1])
        // Not learned yet: the camera learns them in the first set.
        expect(
            screen.items.filter((i) => i.needsTrial).map((i) => i.exerciseId)
        ).toEqual(['ex.glute-bridge', 'ex.wall-push-up'])
        expect(screen.askReadiness).toBe(true)
        expect(screen.weekRings).toMatchObject({
            plannedSets: 8,
            plannedDays: 2,
            completedSets: 0,
        })
    })

    it('Wed 12-02 — the 5-rep trial teaches the camera the wall push-up', async () => {
        const trial = ok(
            await phone.app.motionTrial.execute({
                exerciseId: ex('wall-push-up'),
                frames: wallPushUpFrames(5, phone.clock.now()),
            })
        )
        expect(trial.advice.kind).toBe('recalibrated')
        expect(trial.trial.counted).toBe(5)
        ok(
            await phone.app.saveMotionTemplate.execute({
                exerciseId: ex('wall-push-up'),
                draft: trial.draftToSave!,
            })
        )
        const screen = await today(phone)
        expect(
            screen.items.map((i) => [i.exerciseId, i.mode, i.needsTrial])
        ).toEqual([
            ['ex.march', 'timer', false],
            ['ex.glute-bridge', 'camera', true],
            ['ex.bird-dog', 'timer', false],
            ['ex.wall-push-up', 'camera', false],
        ])
    })

    it('Wed 12-02 — first workout: timer, taps and the camera, then a green summary', async () => {
        phone.at('2026-12-02', '19:10')
        const record = await workout(phone, start)
        workouts.push(record)
        expect(record.sets.map((s) => [s.exerciseId, s.mode])).toEqual([
            ['ex.march', 'timer'],
            ['ex.glute-bridge', 'camera'],
            ['ex.bird-dog', 'timer'],
            ['ex.wall-push-up', 'camera'],
        ])
        expect(record.view.finished).toEqual({
            reason: 'completed',
            completedSets: 4,
            metSets: 4,
            plannedSets: 4,
        })
        const stored = (await phone.stored.sessions.get(record.sessionId))!
        expect(
            stored.setLogs.map((l) => [l.exerciseId, l.countedBy, l.achieved])
        ).toEqual([
            ['ex.march', 'timer', 120],
            ['ex.glute-bridge', 'manual', 10],
            ['ex.bird-dog', 'timer', 40],
            ['ex.wall-push-up', 'camera', 10],
        ])
        // The phone was never touched for the camera set: no corrections.
        expect(stored.setLogs.at(-1)?.corrections).toBe(0)
        expect(phone.process.audio.played.map((c) => c.text)).toContain('열')
        const verdict = await summary(record, 1)
        expect(verdict.verdict.light).toBe('green')
        expect(verdict.askWhichExercises).toBe(false)

        const after = await today(phone)
        expect(after.trainedToday).toBe(true)
        expect(after.dayRings).toMatchObject({
            plannedSets: 4,
            completedSets: 4,
            volume: 1,
        })
    })

    it('Thu 12-03 — the morning question; a rest day', async () => {
        phone.at('2026-12-03', '08:00')
        expect(await answerMorningPain(phone, 1)).toEqual([
            workouts[0]!.sessionId,
        ])
        const screen = await today(phone)
        expect(screen.items).toEqual([])
        expect(screen.morningPainDue).toEqual([])
        expect(
            (await phone.stored.sessions.get(workouts[0]!.sessionId))?.light
        ).toBe('green')
    })

    it('Fri 12-04 — the app is killed mid camera set; the reps survive the restart', async () => {
        phone.at('2026-12-04', '19:00')
        const started = ok(await phone.app.workout.start(start))
        const upToPushUps = await play(phone, started, undefined, {
            until: (v) =>
                v.phase === 'work' && v.exerciseId === 'ex.wall-push-up',
        })
        // The glute bridge was counted by hand; the camera is wanted back.
        ok(await phone.app.workout.retryCamera())
        // Six push-ups in front of the camera, then the OS kills the app.
        const frames = wallPushUpFrames(6, phone.clock.now(), {
            seed: 41,
            tailMs: 500,
        })
        phone.clock.set(frames.at(-1)!.timestampMs)
        phone.process.pose.emit(frames)
        await settle()
        expect(phone.app.workout.view()?.count).toBe(6)
        await settle()

        phone.clock.advance(90_000)
        const restarted = phone.restart()
        expect(restarted.app.workout.view()).toBeUndefined()
        const screen = await today(phone)
        expect(screen.unfinishedSessionId).toBe(started.sessionId)
        const resumed = ok(await phone.app.workout.resumeUnfinished())!
        expect(resumed.phase).toBe('finished')
        expect(resumed.finished).toMatchObject({
            completedSets: 4,
            metSets: 3,
        })
        const stored = (await phone.stored.sessions.get(started.sessionId))!
        expect(stored.isFinished).toBe(true)
        expect(stored.setLogs.at(-1)).toMatchObject({
            exerciseId: 'ex.wall-push-up',
            countedBy: 'camera',
            achieved: 6,
            target: 10,
        })
        workouts.push({
            sessionId: started.sessionId,
            view: resumed,
            sets: upToPushUps.sets,
        })
        // The workout ended while the app was dead: the summary is still asked.
        expect((await today(phone)).summaryDue).toEqual({
            sessionId: started.sessionId,
            completedSets: 4,
            metSets: 3,
        })
        expect((await summary(workouts[1]!, 1)).verdict.light).toBe('green')
        expect((await today(phone)).summaryDue).toBeUndefined()
    })

    it('Sun 12-06 — week 1 review: the partial week is not the schedule', async () => {
        phone.at('2026-12-05', '08:00')
        await answerMorningPain(phone, 1)
        phone.at('2026-12-06', '20:00')
        const screen = await today(phone)
        expect(screen.reviewDue).toBe(true)
        const report = ok(await phone.app.weekReport.execute())
        expect(report.rings).toMatchObject({
            plannedSets: 8,
            completedSets: 8,
            plannedDays: 2,
            trainedDays: 2,
            volume: 1,
            consistency: 1,
        })
        expect(report.rings?.achievement).toBeCloseTo((7 + 6 / 10) / 8)

        const proposal = ok(await phone.app.prepareReview.execute())
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        ok(await phone.app.acceptReview.execute(proposal))
        expect(
            (await activePlanOn(phone, '2026-12-07'))?.plannedDays()
        ).toEqual(['mon', 'wed', 'fri'])
    })

    it('Mon 12-07 — week 2 on the steady days, with the first increases', async () => {
        phone.at('2026-12-07', '07:30')
        const screen = await today(phone)
        expect(
            screen.items.map((i) => [i.exerciseId, i.target, i.mode])
        ).toEqual([
            ['ex.march', { type: 'time', seconds: 125 }, 'timer'],
            ['ex.glute-bridge', { type: 'reps', reps: 10 }, 'camera'],
            ['ex.bird-dog', { type: 'time', seconds: 42 }, 'timer'],
            ['ex.wall-push-up', { type: 'reps', reps: 10 }, 'camera'],
        ])
        const record = await workout(phone, start)
        workouts.push(record)
        expect(record.view.finished).toMatchObject({
            completedSets: 4,
            metSets: 4,
        })
        expect((await summary(record, 1)).verdict.light).toBe('green')
    })

    it('Wed 12-09 — the glute bridge hurts: red, and the user names it', async () => {
        phone.at('2026-12-08', '08:00')
        await answerMorningPain(phone, 1)
        phone.at('2026-12-09', '07:30')
        const record = await workout(phone, start, (v) =>
            v.exerciseId === 'ex.wall-push-up'
                ? { kind: 'camera', reps: 12 }
                : undefined
        )
        workouts.push(record)
        const red = await summary(record, 7, 6)
        expect(red.verdict).toEqual({
            light: 'red',
            reason: '통증 7/10이에요. 이 운동은 쉬고 전문가와 상담해 보세요.',
            seekAdvice: true,
        })
        // "어느 운동이 아팠나요?" lists what the user did.
        expect(red.askWhichExercises).toBe(true)
        expect(red.performedExercises.map((e) => e.name)).toEqual([
            '제자리 걷기',
            '글루트 브리지',
            '버드독',
            '벽 푸시업',
        ])
        ok(
            await phone.app.painfulExercises.execute({
                sessionId: record.sessionId,
                exerciseIds: [ex('glute-bridge')],
            })
        )
        const stored = (await phone.stored.sessions.get(record.sessionId))!
        expect(stored.lightFor(ex('glute-bridge'))).toBe('red')
        expect(stored.lightFor(ex('wall-push-up'))).toBe('green')
        // The camera counted the two extra push-ups too.
        expect(stored.setLogs.at(-1)).toMatchObject({
            countedBy: 'camera',
            achieved: 12,
        })
    })

    it('Fri 12-11 — the bridge rests for the rest of the week, and the screen says so', async () => {
        phone.at('2026-12-10', '08:00')
        await answerMorningPain(phone, 4)
        phone.at('2026-12-11', '07:30')
        const screen = await today(phone)
        expect(screen.painPaused).toEqual([
            { exerciseId: 'ex.glute-bridge', name: '글루트 브리지' },
        ])
        expect(itemIds(screen)).toEqual([
            'ex.march',
            'ex.bird-dog',
            'ex.wall-push-up',
        ])
        // The day is scored against what it offers (bug found here, see README).
        expect(screen.dayRings).toMatchObject({
            plannedSets: 3,
            completedSets: 0,
        })
        const record = await workout(phone, start)
        workouts.push(record)
        expect(record.view.finished).toMatchObject({
            completedSets: 3,
            plannedSets: 3,
        })
        expect((await summary(record, 1)).verdict.light).toBe('green')
        expect((await today(phone)).dayRings).toMatchObject({
            plannedSets: 3,
            completedSets: 3,
            volume: 1,
        })
    })

    it('Sun 12-13 — week 2 review takes the bridge out, with the pain sentence', async () => {
        phone.at('2026-12-12', '08:00')
        await answerMorningPain(phone, 1)
        phone.at('2026-12-13', '20:00')
        const report = ok(await phone.app.weekReport.execute())
        expect(report.rings).toMatchObject({
            plannedSets: 11,
            completedSets: 11,
            plannedDays: 3,
            trainedDays: 3,
            volume: 1,
        })
        const proposal = ok(await phone.app.prepareReview.execute())
        const bridge = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.glute-bridge'
        )!
        expect(bridge.decision).toMatchObject({
            ruleId: 'pain-red',
            action: 'remove',
            reason: '통증이 있어서 다음 주는 쉬어요.',
            stopped: true,
        })
        expect(bridge.after).toBeUndefined()
        expect(proposal.feedback.sentences[2]).toBe(
            '글루트 브리지는 통증 때문에 다음 주에 쉬어 가요. 계속 아프면 전문가와 상담해 보세요.'
        )
        expect(proposal.feedback.perExercise).toContain(
            '글루트 브리지: 목표 달성, 다음 주 통증으로 휴식'
        )
        // The others keep progressing: the light was scoped to the bridge.
        expect(
            proposal.review.diffs
                .filter((d) => d.decision.action === 'increase')
                .map((d) => d.exerciseId)
        ).toEqual(['ex.march', 'ex.bird-dog'])
        expect(proposal.rings).toEqual(report.rings)
        ok(await phone.app.acceptReview.execute(proposal))
        const week3 = (await activePlanOn(phone, '2026-12-14'))!
        expect(week3.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        expect(await exercisesOf(phone, week3)).toEqual([
            'ex.bird-dog',
            'ex.march',
            'ex.wall-push-up',
        ])
    })

    it('Week 3 — three pain-free workouts; the bridge is not offered', async () => {
        for (const date of ['2026-12-14', '2026-12-16', '2026-12-18']) {
            phone.at(date, '07:30')
            await answerMorningPain(phone, 0)
            const screen = await today(phone)
            expect(itemIds(screen), date).toEqual([
                'ex.march',
                'ex.bird-dog',
                'ex.wall-push-up',
            ])
            expect(screen.painPaused).toEqual([])
            const record = await workout(phone, start)
            workouts.push(record)
            expect(record.view.finished?.metSets, date).toBe(3)
            expect((await summary(record, 0)).verdict.light).toBe('green')
        }
    })

    it('Sun 12-20 — week 3 review: after a pain-free week the bridge comes back at the recovery level', async () => {
        phone.at('2026-12-19', '08:00')
        await answerMorningPain(phone, 0)
        phone.at('2026-12-20', '20:00')
        const proposal = ok(await phone.app.prepareReview.execute())
        const bridge = proposal.review.diffs.find(
            (d) => d.exerciseId === 'ex.glute-bridge'
        )!
        expect(bridge.decision).toMatchObject({
            ruleId: 'resume-after-pain',
            action: 'resume',
            reason: '통증으로 쉬었던 운동을 가볍게 다시 시작해요. 다시 아프면 멈추고 전문가와 상담하세요.',
        })
        // 10 reps before the pain → 7 to start again.
        expect(bridge.after).toMatchObject({
            sets: 1,
            target: { type: 'reps', reps: 7 },
        })
        expect(proposal.feedback.perExercise).toContain(
            '글루트 브리지: 쉬었던 운동, 다음 주 가볍게 다시 시작'
        )
        ok(await phone.app.acceptReview.execute(proposal))
        const week4 = (await activePlanOn(phone, '2026-12-21'))!
        const goals = await goalsOf(phone, week4)
        expect(goals.get(ex('glute-bridge'))).toMatchObject({
            revision: 2,
            source: 'rule',
            validFrom: LocalDate.of('2026-12-21'),
        })
        // Goals are versioned, never overwritten: the old one is still there.
        const history = await phone.stored.setPieces.historyFor(
            ex('glute-bridge')
        )
        expect(
            history.all().map((v) => [v.revision, Targets.amount(v.target)])
        ).toEqual([
            [1, 10],
            [2, 7],
        ])
    })

    it('Mon 12-21 — back on 오늘 at the recovery dose; reports and calendar tell the same story', async () => {
        phone.at('2026-12-21', '07:30')
        const screen = await today(phone)
        expect(
            screen.items.find((i) => i.exerciseId === 'ex.glute-bridge')
        ).toMatchObject({ sets: 1, target: { type: 'reps', reps: 7 } })
        const record = await workout(phone, start)
        workouts.push(record)
        expect(record.view.finished?.metSets).toBe(4)
        await summary(record, 0)

        // Every workout of the journey is stored, in order, once.
        const sessions = await phone.stored.sessions.between(
            LocalDate.of('2026-11-30'),
            LocalDate.of('2026-12-27')
        )
        expect(sessions.map((s) => s.id)).toEqual(
            workouts.map((w) => w.sessionId)
        )
        expect(sessions.every((s) => s.isFinished)).toBe(true)

        // Week by week: what was planned, what was done.
        const weeks: [string, number, number, number, number][] = [
            // weekStart, plannedSets, completedSets, plannedDays, trainedDays
            ['2026-11-30', 8, 8, 2, 2],
            ['2026-12-07', 11, 11, 3, 3],
            ['2026-12-14', 9, 9, 3, 3],
            ['2026-12-21', 12, 4, 3, 1],
        ]
        const month = ok(
            await phone.app.monthCalendar.execute({
                anyDay: LocalDate.of('2026-12-01'),
            })
        )
        for (const [
            weekStart,
            plannedSets,
            completedSets,
            days,
            trained,
        ] of weeks) {
            const report = ok(
                await phone.app.weekReport.execute({
                    weekStart: LocalDate.of(weekStart),
                })
            )
            expect(report.rings, weekStart).toMatchObject({
                plannedSets,
                completedSets,
                plannedDays: days,
                trainedDays: trained,
            })
            const row = month.weeks.find(
                (w) => w.weekStart.toString() === weekStart
            )
            expect(row?.rings, weekStart).toEqual(report.rings)
            // Each day's ring holds exactly the sets logged that day.
            for (const cell of row!.days) {
                const logged = sessions
                    .filter((s) => s.date.equals(cell.date))
                    .flatMap((s) => s.setLogs).length
                expect(cell.rings.completedSets, cell.date.toString()).toBe(
                    logged
                )
                const reportDay = report.days.find((d) =>
                    d.date.equals(cell.date)
                )
                expect(reportDay, cell.date.toString()).toEqual(cell.rings)
            }
        }
        // Goals changed in the week rows: the reviews' increases and the bridge's return.
        expect(
            month.weeks.map((w) => [w.weekStart.toString(), w.changedGoals])
        ).toEqual([
            ['2026-11-30', 0],
            ['2026-12-07', 2],
            ['2026-12-14', 2],
            ['2026-12-21', 3],
            ['2026-12-28', 0],
        ])
        // The red day's detail keeps the pain record.
        const red = ok(
            await phone.app.dayDetail.execute({
                date: LocalDate.of('2026-12-09'),
            })
        )[0]!
        expect(red).toMatchObject({ painAfter: 7, light: 'red' })
        expect(red.painfulExercises).toEqual(['ex.glute-bridge'])
    })
})
