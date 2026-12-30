import { ANTHROPIC_SECRET_KEY } from '@yo/ai'
import { ACTION_PLAN_ID_PREFIX } from '@yo/application'
import { stepUpFrames } from '@yo/application/testing'
import { LocalDate } from '@yo/domain'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Phone } from '../harness/phone'
import { answerMorningPain, ex, ok, today } from '../harness/screens'
import { workout } from '../harness/workout'

const API_KEY = 'sk-ant-api03-e2e-BACKUP-a91b'
const day = LocalDate.of

/** Every screen the user can open, as the app would render it at this moment. */
async function everythingSeen(phone: Phone) {
    const { app } = phone
    const sessions = await phone.stored.sessions.between(
        day('2026-11-01'),
        day('2026-12-31')
    )
    const trainedDays = [...new Set(sessions.map((s) => s.date.toString()))]
    return {
        today: ok(await app.today.execute({ cameraAvailable: true })),
        weeks: await Promise.all(
            ['2026-11-30', '2026-12-07'].map(async (w) =>
                ok(await app.weekReport.execute({ weekStart: day(w) }))
            )
        ),
        calendars: await Promise.all(
            ['2026-11-15', '2026-12-15'].map(async (d) =>
                ok(await app.monthCalendar.execute({ anyDay: day(d) }))
            )
        ),
        history: await Promise.all(
            trainedDays.map(async (d) =>
                ok(await app.dayDetail.execute({ date: day(d) }))
            )
        ),
        // Trend charts: the line is drawn from its values (a function on screen).
        progress: ok(await app.exerciseProgress.execute()).map((p) => ({
            ...p,
            trend: {
                ...p.trend,
                line: p.trend.line && {
                    ...p.trend.line,
                    at: [0, 1, 2, 3].map((x) => p.trend.line!.at(x)),
                },
            },
        })),
        exercises: ok(await app.exercises.execute()),
        preferences: ok(await app.preferences.execute()),
        actionPlans: ok(await app.actionPlans.execute()),
        reviewDue: ok(await app.today.execute({ cameraAvailable: true }))
            .reviewDue,
    }
}

/**
 * Invariant 5 (local-first) and invariant 1 (keys only in the secure store): two weeks
 * of real use are exported as the file the app offers after a review, and imported on a
 * new, empty phone. Everything the user sees there is the same — today, reports, the
 * calendar, every day's history, goals, reminders, the camera's own motion template —
 * except the API key, which must be entered again. Then the new phone carries on.
 */
describe('journey: backup and restore to a new phone', () => {
    let phone: Phone
    let newPhone: Phone
    let backup: string

    beforeAll(async () => {
        phone = await Phone.open({
            name: 'old',
            date: '2026-11-30',
            time: '07:00',
        })
        newPhone = await Phone.open({
            name: 'new',
            date: '2026-12-10',
            time: '20:00',
        })
    })
    afterAll(async () => {
        await phone.close()
        await newPhone.close()
    })

    const train = async (
        date: string,
        painAfter: number,
        request: { minimal?: boolean } = {}
    ) => {
        phone.at(date, '07:00')
        await answerMorningPain(phone, 1)
        const record = await workout(phone, {
            cameraAvailable: true,
            readiness: { sleep: 1, fatigue: 2, pain: 1 },
            ...request,
        })
        ok(
            await phone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter,
                rpe: 6,
            })
        )
        return record
    }

    it('two weeks on the old phone: workouts, pain, a review, a reminder, an archive, a new exercise, an AI key', async () => {
        ok(
            await phone.app.onboarding.execute({
                goal: 'fitness',
                availableDays: ['mon', 'wed', 'fri'],
                equipment: ['stepBox', 'mat'],
                timeZone: 'Asia/Seoul',
            })
        )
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
        ok(
            await phone.app.createActionPlan.execute({
                weekday: 'wed',
                time: '07:00',
                place: '거실',
            })
        )
        await train('2026-11-30', 1)
        const wednesday = await train('2026-12-02', 4)
        ok(
            await phone.app.painfulExercises.execute({
                sessionId: wednesday.sessionId,
                exerciseIds: [ex('glute-bridge')],
            })
        )
        // A busy Friday: the 5-minute version.
        const friday = await train('2026-12-04', 0, { minimal: true })
        expect(
            (await phone.stored.sessions.get(friday.sessionId))?.minimal
        ).toBe(true)

        phone.at('2026-12-06', '20:00')
        const proposal = ok(await phone.app.prepareReview.execute())
        const decision = ok(await phone.app.acceptReview.execute(proposal))
        expect(decision.offerBackup).toEqual({})
        // The backup offered after the review (the user shares it to Files).
        ok(await phone.app.exportBackup.execute())

        await train('2026-12-07', 0)
        phone.at('2026-12-08', '12:00')
        ok(
            await phone.app.createExercise.execute({
                name: '수건 로우',
                icon: 'figure.strengthtraining.traditional',
                modality: 'strength',
                muscles: [{ group: 'upperBack', weight: 1 }],
                goal: { sets: 2, seconds: 40, restSec: 30 },
            })
        )
        phone.at('2026-12-09', '06:50')
        ok(
            await phone.app.archiveExercise.execute({
                exerciseId: ex('bird-dog'),
            })
        )
        await train('2026-12-09', 1)
        phone.at('2026-12-10', '19:00')
        ok(
            await phone.app.saveAiApiKey.execute({
                provider: 'anthropic',
                apiKey: API_KEY,
            })
        )
        expect(
            phone.process.notifications.withPrefix(ACTION_PLAN_ID_PREFIX).length
        ).toBeGreaterThan(0)
    })

    it('Thu 12-10 — exports the backup: the key is not in it', async () => {
        phone.at('2026-12-10', '20:00')
        const exported = ok(
            await phone.app.exportBackup.execute({ share: true })
        )
        expect(exported.shared).toBe(true)
        expect(exported.file.fileName).toBe('yo-backup-2026-12-10.json')
        backup = phone.process.backupFiles.written.get(exported.file.fileName)!
        expect(JSON.parse(backup)).toMatchObject({ format: 'yo-backup' })
        expect(backup).not.toContain(API_KEY)
        expect(backup).not.toContain(ANTHROPIC_SECRET_KEY)
    })

    it('a damaged file changes nothing on the new phone', async () => {
        newPhone.process.backupFiles.nextPick = backup.slice(
            0,
            backup.length / 2
        )
        const refused = await newPhone.app.importBackup.execute()
        expect(refused.ok).toBe(false)
        expect(await newPhone.stored.profile.get()).toBeUndefined()
        // Cancelling the file picker changes nothing either.
        newPhone.process.backupFiles.nextPick = undefined
        const cancelled = await newPhone.app.importBackup.execute()
        expect(!cancelled.ok && cancelled.error.code).toBe('backup.cancelled')
        expect(await newPhone.stored.profile.get()).toBeUndefined()
    })

    it('the new phone shows exactly what the old one showed — except the API key', async () => {
        newPhone.process.backupFiles.nextPick = backup
        const restoredAt = newPhone.clock.now()
        const restored = ok(await newPhone.app.importBackup.execute())
        expect(restored.counts['sessions']).toBe(5)
        expect(restored.skippedSecretSettings).toBe(0)

        for (const [date, time] of [
            ['2026-12-10', '20:00'],
            ['2026-12-11', '07:00'],
            ['2026-12-13', '20:00'],
        ] as const) {
            phone.at(date, time)
            newPhone.at(date, time)
            expect(await everythingSeen(newPhone), `${date} ${time}`).toEqual(
                await everythingSeen(phone)
            )
        }
        // Goal histories, versions and reasons, every one.
        for (const e of await phone.stored.exercises.list())
            expect(
                (await newPhone.stored.setPieces.historyFor(e.id)).all()
            ).toEqual((await phone.stored.setPieces.historyFor(e.id)).all())
        expect(
            await newPhone.stored.templates.latestFor(ex('step-up'))
        ).toEqual(await phone.stored.templates.latestFor(ex('step-up')))
        // Reminders are booked again on the new phone: Wednesdays 07:00, from now on.
        const reminders = newPhone.process.notifications.withPrefix(
            ACTION_PLAN_ID_PREFIX
        )
        expect(reminders.length).toBeGreaterThan(0)
        for (const reminder of reminders) {
            expect(reminder.at).toBeGreaterThan(restoredAt)
            const local = new Date(reminder.at + 9 * 3_600_000)
            expect([local.getUTCDay(), local.getUTCHours()]).toEqual([3, 7])
        }
        // The one difference: AI must be connected again.
        expect(ok(await phone.app.aiConnection.execute()).connected).toBe(true)
        expect(ok(await newPhone.app.aiConnection.execute())).toEqual({
            provider: 'anthropic',
            model: ok(await phone.app.aiConnection.execute()).model,
            connected: false,
        })
        expect(newPhone.process.secrets.values.size).toBe(0)
    })

    it('Fri 12-11 — the new phone carries on: its camera counts with the restored template, and the review works', async () => {
        newPhone.at('2026-12-11', '07:00')
        const screen = await today(newPhone)
        expect(
            screen.items.find((i) => i.exerciseId === 'ex.step-up')?.mode
        ).toBe('camera')
        const record = await workout(newPhone, { cameraAvailable: true })
        const stored = (await newPhone.stored.sessions.get(record.sessionId))!
        expect(
            stored.setLogs
                .filter((l) => l.exerciseId === 'ex.step-up')
                .every((l) => l.countedBy === 'camera' && l.achieved >= 15)
        ).toBe(true)
        // New rows never collide with restored ones.
        expect(stored.id).toMatch(/-new-/)
        ok(
            await newPhone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter: 0,
                rpe: 6,
            })
        )
        newPhone.at('2026-12-13', '20:00')
        const proposal = ok(await newPhone.app.prepareReview.execute())
        expect(proposal.source).toBe('rules')
        expect(
            proposal.review.diffs.find((d) => d.exerciseId === 'ex.bird-dog')
                ?.decision.ruleId
        ).toBe('archived')
        ok(await newPhone.app.acceptReview.execute(proposal))
        expect(ok(await newPhone.app.weekReport.execute()).rings).toMatchObject(
            { trainedDays: 3, plannedDays: 3 }
        )
    })
})
