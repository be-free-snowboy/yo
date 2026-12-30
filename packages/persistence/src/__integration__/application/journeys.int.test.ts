import { SettingKeys, type ReviewProposal } from '@yo/application'
import {
    ManualClock,
    seed,
    stepUpFrames,
    trained,
} from '@yo/application/testing'
import { LocalDate, SequentialIdGenerator, asId } from '@yo/domain'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createRepositories } from '../../repositories'
import type { NodeSqliteDatabase } from '../../node'
import { openDatabase, sqliteApplication } from './harness'

const day = LocalDate.of
const PHASE_END = 'yo.phase-end'

let db: NodeSqliteDatabase
beforeEach(async () => {
    db = await openDatabase()
})
afterEach(async () => {
    await db.close()
})

describe('journey: onboarding on a Friday (SQLite)', () => {
    it('stores the profile, the library exercises with starter templates, the goals and the active first week', async () => {
        const t = sqliteApplication(db)
        const result = (
            await t.app.onboarding.execute({
                goal: 'rehab',
                availableDays: ['mon', 'wed', 'fri', 'sun'],
                equipment: ['stepBox', 'chair'],
                soreAreas: ['shoulder'],
                timeZone: 'Asia/Seoul',
                medicalNoticeAccepted: true,
            })
        ).unwrap()
        const repos = createRepositories(db)
        const plan = await repos.plans.activeOn(day('2026-12-18'))
        expect(plan?.id).toBe(result.plan.id)
        expect(plan?.plannedDays()).toEqual(['fri', 'sun'])
        expect((await repos.profile.get())?.medicalNoticeAcceptedAt).toBe(
            t.clock.now()
        )
        const stepUp = await repos.exercises.get(asId('ex.step-up'))
        expect(stepUp?.isMotionCapable()).toBe(true)
        expect((await repos.templates.latestFor(stepUp!.id))?.isStarter()).toBe(
            true
        )
        // Nothing loads the sore shoulder (P3).
        for (const e of await repos.exercises.list())
            expect(e.loads).not.toContain('shoulder')

        const today = (
            await t.app.today.execute({ cameraAvailable: true })
        ).unwrap()
        expect(today.items.length).toBe(result.exerciseCount)
        expect(
            today.items.find((i) => i.exerciseId === 'ex.step-up')?.needsTrial
        ).toBe(true)

        // Saturday: nothing planned; Sunday: the same workout again.
        t.clock.setLocal('2026-12-19', '09:00')
        expect(
            (await t.app.today.execute({ cameraAvailable: true })).unwrap()
                .items
        ).toEqual([])
        t.clock.setLocal('2026-12-20', '09:00')
        expect(
            (await t.app.today.execute({ cameraAvailable: true })).unwrap()
                .items.length
        ).toBe(result.exerciseCount)
    })
})

it('persists a workout added for today across an app restart before the next plan begins', async () => {
    const clock = ManualClock.at('2026-12-20', '18:00')
    const t = sqliteApplication(db, { clock })
    const {
        plan,
        exercises: [plank],
    } = await seed(t.repos, [{ key: 'plank', sets: 1 }], {
        date: '2026-12-21',
        days: ['mon', 'sun'],
    })
    if (!plank) throw new Error('Expected exercise')
    const request = {
        date: clock.today(),
        exerciseId: plank.id,
        selected: true,
    }
    ;(await t.app.workout.setTodayExercise(request)).unwrap()

    const restored = sqliteApplication(db, { clock })
    const today = (
        await restored.app.today.execute({ cameraAvailable: false })
    ).unwrap()
    expect(today.items.map((item) => item.exerciseId)).toEqual([plank.id])
    ;(await restored.app.workout.start({ cameraAvailable: false })).unwrap()
    expect((await restored.repos.sessions.unfinished())?.date.toString()).toBe(
        '2026-12-20'
    )
    expect(
        await restored.app.workout.setTodayExercise({
            ...request,
            selected: false,
        })
    ).toMatchObject({
        ok: false,
        error: { code: 'plan.today_unavailable' },
    })
    expect((await restored.repos.plans.get(plan.id))?.days).toEqual(plan.days)
})

describe('journey: camera + timer workout, phone locked, app killed and restarted (SQLite)', () => {
    it('calibrates the starter, counts camera sets, logs the timed sets that elapsed and resumes', async () => {
        const clock = ManualClock.at('2026-12-18', '19:00')
        const ids = new SequentialIdGenerator()
        const t = sqliteApplication(db, { clock, ids })
        await seed(
            t.repos,
            [
                {
                    key: 'step-up',
                    sets: 2,
                    reps: 5,
                    restSec: 30,
                    template: 'starter',
                },
                { key: 'plank', sets: 2, seconds: 30, restSec: 20 },
            ],
            { date: '2026-12-18' }
        )
        // The 5-rep trial personalizes the starter before the camera may count.
        const trial = (
            await t.app.motionTrial.execute({
                exerciseId: asId('ex.step-up'),
                frames: stepUpFrames(5, 0, { randomSeed: 21, tailMs: 2000 }),
            })
        ).unwrap()
        expect(trial.advice.kind).toBe('recalibrated')
        await t.app.saveMotionTemplate.execute({
            exerciseId: asId('ex.step-up'),
            draft: trial.draftToSave!,
        })

        const start = (
            await t.app.workout.start({ cameraAvailable: true })
        ).unwrap()
        expect(start).toMatchObject({
            mode: 'camera',
            phase: 'work',
            trialRequired: [],
        })
        const repos = createRepositories(db)

        // Set 1 and set 2 counted by the camera, never touched.
        const countSet = async (randomSeed: number) => {
            const frames = stepUpFrames(5, clock.now(), { randomSeed })
            clock.set(frames.at(-1)!.timestampMs)
            t.pose.emit(frames)
            return (await t.app.workout.tick()).unwrap()
        }
        const first = await countSet(30)
        expect(first).toMatchObject({ completedSets: 1, phase: 'rest' })
        expect((await repos.sessions.unfinished())?.setLogs).toHaveLength(1)
        expect(t.pose.running).toBe(false) // the camera rests too (thermal budget)
        clock.advance(31_000)
        expect((await t.app.workout.tick()).unwrap().phase).toBe('work')
        expect(t.pose.running).toBe(true)
        expect((await countSet(31)).completedSets).toBe(2)
        expect((await repos.sessions.unfinished())?.setLogs).toHaveLength(2)

        // Resting before the planks: alerts for the whole timed chain are booked
        // (rest, plank 1, rest, plank 2).
        const restEndsAt = t.app.workout.view()!.endsAt!
        expect(
            [...t.notifications.pending.keys()].filter((k) =>
                k.startsWith(PHASE_END)
            )
        ).toHaveLength(4)

        // Phone locked; 70 s later the OS kills the app.
        clock.set(restEndsAt + 30_000 + 10_000)
        const restarted = sqliteApplication(db, { clock, ids })
        const resumed = (
            await restarted.app.workout.resumeUnfinished()
        ).unwrap()!
        expect(resumed.phase).toBe('rest')
        expect(resumed.exerciseName).toBe('플랭크')
        expect(resumed.completedSets).toBe(3)
        const afterRestart = (await repos.sessions.unfinished())!
        expect(
            afterRestart.setLogs.map((l) => [
                l.exerciseId,
                l.countedBy,
                l.achieved,
            ])
        ).toEqual([
            ['ex.step-up', 'camera', 5],
            ['ex.step-up', 'camera', 5],
            ['ex.plank', 'timer', 30],
        ])
        // The new process re-books the alerts and the Live Activity.
        expect(restarted.liveActivity.running).toBe(true)
        expect(restarted.notifications.pending.size).toBeGreaterThan(0)

        clock.advance(120_000)
        const done = (await restarted.app.workout.tick()).unwrap()
        expect(done.finished).toMatchObject({
            reason: 'completed',
            completedSets: 4,
            metSets: 4,
        })
        const session = (
            await repos.sessions.between(day('2026-12-18'), day('2026-12-18'))
        )[0]!
        expect(session.isFinished).toBe(true)
        expect(session.setLogs).toHaveLength(4)
        expect(
            await repos.settings.get(SettingKeys.workoutJournal)
        ).toBeUndefined()

        const summary = (
            await restarted.app.workoutSummary.execute({
                sessionId: session.id,
                painAfter: 1,
                rpe: 6,
            })
        ).unwrap()
        expect(summary.verdict.light).toBe('green')
    })
})

describe('journey: pain red → removed next week → back after a pain-free week (SQLite)', () => {
    it('follows the pain light through two reviews', async () => {
        const clock = ManualClock.at('2026-12-11', '20:00')
        const t = sqliteApplication(db, { clock })
        const { pieces } = await seed(
            t.repos,
            [
                { key: 'squat', sets: 3, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-07', days: ['mon', 'wed', 'fri'] }
        )
        const sessions = await trained(
            t.repos,
            ['2026-12-07', '2026-12-09', '2026-12-11'],
            pieces
        )
        // Friday: the squats hurt.
        const friday = sessions[2]!
        const pain = (
            await t.app.workoutSummary.execute({
                sessionId: friday.id,
                painAfter: 7,
            })
        ).unwrap()
        expect(pain.verdict).toMatchObject({ light: 'red', seekAdvice: true })
        expect(pain.askWhichExercises).toBe(true)
        await t.app.painfulExercises.execute({
            sessionId: friday.id,
            exerciseIds: [asId('ex.squat')],
        })

        // Sunday review: squats leave next week, planks continue.
        clock.setLocal('2026-12-13', '20:00')
        const first = (await t.app.prepareReview.execute()).unwrap()
        const squat = first.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )!
        expect(squat.decision).toMatchObject({
            action: 'remove',
            stopped: true,
        })
        await t.app.acceptReview.execute(first)
        const week2 = (await t.repos.plans.activeOn(day('2026-12-14')))!
        const week2Goals = await Promise.all(
            week2.allSetPieceIds().map((id) => t.repos.setPieces.get(id))
        )
        expect(week2Goals.map((g) => g?.exerciseId)).toEqual(['ex.plank'])

        // A pain-free week of planks.
        const planks = week2Goals.flatMap((g) => (g ? [g] : []))
        const week2Sessions = await trained(
            t.repos,
            ['2026-12-14', '2026-12-16', '2026-12-18'],
            planks
        )
        for (const s of week2Sessions)
            expect(
                (
                    await t.app.workoutSummary.execute({
                        sessionId: s.id,
                        painAfter: 0,
                    })
                ).unwrap().verdict.light
            ).toBe('green')

        // Next review: squats come back gently, on their former days.
        clock.setLocal('2026-12-20', '20:00')
        const second = (await t.app.prepareReview.execute()).unwrap()
        const back = second.review.diffs.find(
            (d) => d.exerciseId === 'ex.squat'
        )!
        expect(back.decision.action).toBe('resume')
        expect(back.after?.target).toEqual({ type: 'reps', reps: 7 })
        await t.app.acceptReview.execute(second)
        const week3 = (await t.repos.plans.activeOn(day('2026-12-21')))!
        const history = await t.repos.setPieces.historyFor(asId('ex.squat'))
        const resumed = history.currentAt(day('2026-12-21'))!
        expect(week3.days.mon).toContain(resumed.id)
        expect(resumed).toMatchObject({ revision: 2, source: 'rule' })
        expect(resumed.reason).toContain('전문가')
    })
})

describe('journey: weekly review accepted → goals versioned, plan activated (SQLite)', () => {
    let proposal: ReviewProposal
    it('stores new versions next to the old ones and switches plans in one transaction', async () => {
        const clock = ManualClock.at('2026-12-20', '20:00')
        const t = sqliteApplication(db, { clock })
        const { pieces, plan } = await seed(
            t.repos,
            [
                { key: 'squat', sets: 3, reps: 10 },
                { key: 'plank', sets: 2, seconds: 30 },
            ],
            { date: '2026-12-14', days: ['mon', 'wed', 'fri'] }
        )
        await trained(
            t.repos,
            ['2026-12-14', '2026-12-16', '2026-12-18'],
            pieces,
            {
                achieved: (p) => (p.target.type === 'reps' ? 12 : 36),
                rpe: 6,
            }
        )
        proposal = (await t.app.prepareReview.execute()).unwrap()
        const changed = proposal.review.diffs.filter((d) => d.changed)
        expect(changed.map((d) => d.exerciseId).toSorted()).toEqual([
            'ex.plank',
            'ex.squat',
        ])
        // Nothing is stored before the user accepts.
        expect(
            (await t.repos.setPieces.historyFor(asId('ex.squat'))).all()
        ).toHaveLength(1)

        const decision = (await t.app.acceptReview.execute(proposal)).unwrap()
        expect(decision.storedGoals).toBe(2)
        for (const id of ['ex.squat', 'ex.plank'] as const) {
            const history = await t.repos.setPieces.historyFor(asId(id))
            expect(history.all().map((v) => v.revision)).toEqual([1, 2])
            const next = history.latest()!
            expect(next.validFrom.toString()).toBe('2026-12-21')
            expect(next.source).toBe('rule')
            expect(next.reason?.length).toBeGreaterThan(0)
            expect(history.currentAt(day('2026-12-18'))?.revision).toBe(1)
        }
        expect((await t.repos.plans.get(plan.id))?.status).toBe('archived')
        expect((await t.repos.plans.activeOn(day('2026-12-21')))?.id).toBe(
            decision.plan.id
        )
        // Monday: the workout uses the new goals.
        clock.setLocal('2026-12-21', '08:00')
        const today = (
            await t.app.today.execute({ cameraAvailable: false })
        ).unwrap()
        expect(
            today.items.find((i) => i.exerciseId === 'ex.squat')?.target
        ).toEqual({ type: 'reps', reps: 12 })

        // A second accept of the same proposal changes nothing.
        expect((await t.app.acceptReview.execute(proposal)).ok).toBe(false)
        expect(
            (await t.repos.setPieces.historyFor(asId('ex.squat'))).all()
        ).toHaveLength(2)
    })
})

describe('journey: backup round-trip (SQLite → file → new phone)', () => {
    it('restores everything but the API keys', async () => {
        const clock = ManualClock.at('2026-12-18', '09:00')
        const t = sqliteApplication(db, { clock })
        await t.app.onboarding.execute({
            goal: 'fitness',
            availableDays: ['mon', 'wed', 'fri', 'sun'],
            equipment: ['stepBox', 'mat'],
            timeZone: 'Asia/Seoul',
        })
        await t.app.createActionPlan.execute({
            weekday: 'sun',
            time: '10:00',
            place: '거실',
        })
        await t.app.saveAiApiKey.execute({
            provider: 'anthropic',
            apiKey: 'sk-ant-secret-123',
        })
        await t.app.workout.start({ cameraAvailable: false })
        await t.app.workout.skip()
        await t.app.workout.completeSet({ achieved: 15 })
        await t.app.workout.end()

        const exported = (await t.app.exportBackup.execute()).unwrap()
        const text = t.backupFiles.written.get(exported.file.fileName)!
        expect(text).not.toContain('sk-ant-secret-123')
        expect(JSON.parse(text).format).toBe('yo-backup')

        const phone = await openDatabase()
        try {
            const restoredApp = sqliteApplication(phone, { clock })
            restoredApp.backupFiles.nextPick = text
            const summary = (
                await restoredApp.app.importBackup.execute()
            ).unwrap()
            expect(summary.counts['sessions']).toBe(1)
            const original = createRepositories(db)
            const copy = createRepositories(phone)
            expect(await copy.plans.all()).toEqual(await original.plans.all())
            expect(await copy.sessions.all()).toEqual(
                await original.sessions.all()
            )
            expect(await copy.setPieces.all()).toEqual(
                await original.setPieces.all()
            )
            expect((await copy.profile.get())?.toProps()).toEqual(
                (await original.profile.get())?.toProps()
            )
            // Reminders come back with the action plans; the AI key does not.
            expect(
                [...restoredApp.notifications.pending.keys()].some((k) =>
                    k.startsWith('yo.action-plan')
                )
            ).toBe(true)
            expect(
                (await restoredApp.app.aiConnection.execute()).unwrap()
                    .connected
            ).toBe(false)
            // The restored phone carries on: today's overview works from the copy.
            expect(
                (
                    await restoredApp.app.today.execute({
                        cameraAvailable: false,
                    })
                ).unwrap().trainedToday
            ).toBe(true)
        } finally {
            await phone.close()
        }
    })
})
