import { ANTHROPIC_DEFAULT_MODEL, ANTHROPIC_SECRET_KEY, LlmError } from '@yo/ai'
import type { ReviewProposal } from '@yo/application'
import { Result, type ExerciseId } from '@yo/domain'
import { SecretKeyPolicy } from '@yo/persistence'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FakeModel, FakeProviders, payloadOf } from '../harness/ai'
import { Phone } from '../harness/phone'
import { activePlanOn, ex, goalsOf, ok, today } from '../harness/screens'
import { workout } from '../harness/workout'

const API_KEY = 'sk-ant-api03-e2e-DO-NOT-LEAK-7f3c9a'

/** Rule-engine goals of a proposal as plain facts (ids differ between two prepares). */
const goalFacts = (proposal: ReviewProposal) =>
    proposal.newGoals
        .map((g) => [g.exerciseId, g.sets, g.target, g.revision])
        .toSorted((a, b) => String(a[0]).localeCompare(String(b[0])))

/** Exercise ids per planned day of a proposal (goal ids differ between prepares). */
async function layoutOf(phone: Phone, proposal: ReviewProposal) {
    const goals = await goalsOf(phone, proposal.plan, proposal)
    const byPiece = new Map(
        [...goals.values()].map((g) => [g.id, g.exerciseId])
    )
    return proposal.plan
        .plannedDays()
        .map((day) => [
            day,
            proposal.plan.setPiecesOn(day).map((id) => byPiece.get(id)),
        ])
}

/** Every key path of a JSON value, with its leaf. */
function leaves(value: unknown, path = ''): [string, unknown][] {
    if (Array.isArray(value))
        return value.flatMap((v, i) => leaves(v, `${path}[${i}]`))
    if (value !== null && typeof value === 'object')
        return Object.entries(value).flatMap(([k, v]) =>
            leaves(v, path ? `${path}.${k}` : k)
        )
    return [[path, value]]
}

/**
 * §8 — the optional AI coach, through the real planning service with a fake provider.
 *
 * The model may only place the rule engine's exercises and word the reasons. It sees
 * aggregates — never a pain score, a stored id or the time zone — its answer is
 * sanitized against the rule engine, any failure falls back to the rules with the
 * reason, and the API key lives only in the secure store: never in a request, a
 * setting or a backup.
 */
describe('journey: AI week planning with a fake provider', () => {
    let phone: Phone
    const model = new FakeModel(
        'anthropic',
        () => phone.process.secrets,
        ANTHROPIC_SECRET_KEY
    )
    const providers = new FakeProviders(() => model)

    beforeAll(async () => {
        phone = await Phone.open({
            name: 'ai',
            date: '2026-12-07',
            time: '07:00',
            llm: providers,
        })
    })
    afterAll(async () => {
        await phone.close()
    })

    const train = async (date: string, painAfter: number, rpe = 7) => {
        phone.at(date, '07:00')
        const record = await workout(phone, { cameraAvailable: true })
        const answer = ok(
            await phone.app.workoutSummary.execute({
                sessionId: record.sessionId,
                painAfter,
                rpe,
            })
        )
        return { record, answer }
    }

    it('Week 1 — four exercises, three days; yellow on the bridge, red on the squats', async () => {
        const first = ok(
            await phone.app.onboarding.execute({
                goal: 'fitness',
                availableDays: ['mon', 'wed', 'fri', 'sun'],
                equipment: ['mat'],
                timeZone: 'Asia/Seoul',
            })
        )
        expect(first.plan.plannedDays()).toEqual(['mon', 'wed', 'fri'])
        expect((await today(phone)).items.map((i) => i.exerciseId)).toEqual([
            'ex.march',
            'ex.squat',
            'ex.glute-bridge',
            'ex.bird-dog',
        ])
        expect((await train('2026-12-07', 1)).answer.verdict.light).toBe(
            'green'
        )
        const wednesday = await train('2026-12-09', 4)
        expect(wednesday.answer.verdict.light).toBe('yellow')
        ok(
            await phone.app.painfulExercises.execute({
                sessionId: wednesday.record.sessionId,
                exerciseIds: [ex('glute-bridge')],
            })
        )
        const friday = await train('2026-12-11', 7)
        expect(friday.answer.verdict.light).toBe('red')
        ok(
            await phone.app.painfulExercises.execute({
                sessionId: friday.record.sessionId,
                exerciseIds: [ex('squat')],
            })
        )
    })

    it('Sat 12-12 — connects Anthropic with an API key: kept in the secure store only', async () => {
        phone.at('2026-12-12', '10:00')
        expect(ok(await phone.app.aiConnection.execute())).toEqual({
            connected: false,
        })
        expect(
            ok(
                await phone.app.saveAiApiKey.execute({
                    provider: 'anthropic',
                    apiKey: `  ${API_KEY}  `,
                })
            )
        ).toEqual({
            provider: 'anthropic',
            model: ANTHROPIC_DEFAULT_MODEL,
            connected: true,
        })
        expect(phone.process.secrets.values.get(ANTHROPIC_SECRET_KEY)).toBe(
            API_KEY
        )
        expect(await phone.stored.settings.get('ai.provider')).toBe('anthropic')
        expect(await phone.stored.settings.get('ai.model')).toBe(
            ANTHROPIC_DEFAULT_MODEL
        )
        // No setting holds the key.
        const rows = await phone.db.all<{ key: string; value: string }>(
            'SELECT key, value FROM settings'
        )
        expect(rows.some((r) => r.value.includes(API_KEY))).toBe(false)
    })

    it('Sun 12-13 — a good answer is sanitized; the model saw aggregates only', async () => {
        phone.at('2026-12-13', '20:00')
        const rules = ok(
            await phone.app.prepareReview.execute({ useAi: false })
        )
        expect(model.requests).toHaveLength(0)

        // The model answers like a model: mostly right, with things the app must cut.
        model.willAnswer((payload) => {
            const ref = (name: string) =>
                payload.exercises.find((e) => e.name === name)!.ref
            const [march, bridge, birdDog, squat] = [
                ref('제자리 걷기'),
                ref('글루트 브리지'),
                ref('버드독'),
                ref('스쿼트'),
            ]
            return Result.ok({
                model: ANTHROPIC_DEFAULT_MODEL,
                json: {
                    days: [
                        {
                            weekday: 'mon',
                            exercises: [march, bridge, birdDog, 'e99'],
                        },
                        // Not an available day.
                        { weekday: 'tue', exercises: [march] },
                        // The red squats sneak back in.
                        {
                            weekday: 'wed',
                            exercises: [march, bridge, birdDog, squat],
                        },
                        { weekday: 'sun', exercises: [birdDog, bridge, march] },
                    ],
                    changes: [
                        {
                            ref: march,
                            reason: '꾸준히 했어요. 자세한 건 https://example.com/tips 를 보세요.',
                        },
                        { ref: 'e77', reason: '없는 운동이에요.' },
                    ],
                    weeklyFeedback: {
                        result: '세 번 모두 해냈어요.',
                        strength: '**버드독**이 안정적이에요.',
                        change: '다음 주는 금요일 대신 일요일에 해요.',
                    },
                    // A model cannot set a number: extra fields are ignored.
                    sets: 9,
                },
            })
        })
        const proposal = ok(await phone.app.prepareReview.execute())
        expect(providers.created).toEqual([
            { provider: 'anthropic', model: ANTHROPIC_DEFAULT_MODEL },
        ])
        expect(proposal.source).toBe('ai')
        expect(proposal.aiFallback).toBeUndefined()

        // Placement: available days only, no unknown or red exercise.
        expect(proposal.plan.plannedDays()).toEqual(['mon', 'wed', 'sun'])
        const placed = await goalsOf(phone, proposal.plan, proposal)
        expect([...placed.keys()].toSorted()).toEqual([
            'ex.bird-dog',
            'ex.glute-bridge',
            'ex.march',
        ])
        for (const day of proposal.plan.plannedDays())
            expect(proposal.plan.setPiecesOn(day)).toHaveLength(3)
        // Numbers: exactly the rule engine's.
        expect(goalFacts(proposal)).toEqual(goalFacts(rules))
        expect(proposal.review.diffs).toEqual(rules.review.diffs)
        // Words: the model's, cleaned.
        const marchReason = proposal.aiReasons.get(ex('march') as ExerciseId)
        expect(marchReason).toContain('꾸준히 했어요.')
        expect(marchReason).not.toMatch(/https?:|example\.com/)
        expect([...proposal.aiReasons.keys()]).toEqual(['ex.march'])
        expect(proposal.feedback.sentences).toEqual([
            '세 번 모두 해냈어요.',
            '버드독이 안정적이에요.',
            '다음 주는 금요일 대신 일요일에 해요.',
        ])

        // What the model saw: aggregates, refs and colours.
        const request = model.requests[0]!
        const sent = `${request.system}\n${request.user}`
        for (const secret of [
            'Asia/Seoul',
            API_KEY,
            'ex.',
            'sp-ai',
            'ses-ai',
            'plan-ai',
            'tpl-ai',
        ])
            expect(sent, secret).not.toContain(secret)
        const payload = payloadOf(request)
        expect(payload.availableDays).toEqual(['mon', 'wed', 'fri', 'sun'])
        const painLeaves = leaves(payload).filter(([path]) =>
            /pain/i.test(path)
        )
        expect(painLeaves.length).toBeGreaterThan(0)
        expect(
            painLeaves.filter(
                ([, leaf]) => !['green', 'yellow', 'red'].includes(String(leaf))
            )
        ).toEqual([])
        const lights = Object.fromEntries(
            payload.exercises.map((e) => [e.name, e.lastWeek?.painLight])
        )
        expect(lights).toEqual({
            '제자리 걷기': 'green',
            스쿼트: 'red',
            '글루트 브리지': 'yellow',
            버드독: 'green',
        })
        expect(
            payload.exercises.find((e) => e.name === '스쿼트')
        ).toMatchObject({ schedulable: false, nextWeek: null })

        // Accepting stores the rule engine's goals with the AI's placement.
        ok(await phone.app.acceptReview.execute(proposal))
        const week2 = (await activePlanOn(phone, '2026-12-14'))!
        expect(week2.plannedDays()).toEqual(['mon', 'wed', 'sun'])
        const stored = await goalsOf(phone, week2)
        expect(stored.get(ex('march'))?.target).toEqual(
            rules.review.diffs.find((d) => d.exerciseId === 'ex.march')?.after
                ?.target
        )
    })

    it('Week 2 — the AI placement is the schedule: Friday off, Sunday on', async () => {
        for (const date of ['2026-12-14', '2026-12-16']) await train(date, 0, 6)
        phone.at('2026-12-18', '07:00')
        expect((await today(phone)).items).toEqual([])
        const sunday = await train('2026-12-20', 0, 6)
        expect(sunday.record.view.finished?.completedSets).toBe(6)
    })

    it('Sun 12-20 — a failing provider: the rules decide, and the reason is given', async () => {
        phone.at('2026-12-20', '20:00')
        const rules = ok(
            await phone.app.prepareReview.execute({ useAi: false })
        )

        // After a pain-free week the squats come back gently — on the schedule the AI
        // placed, not on the Friday they left (bug found here, see README).
        expect(await layoutOf(phone, rules)).toEqual([
            ['mon', ['ex.march', 'ex.glute-bridge', 'ex.bird-dog', 'ex.squat']],
            ['wed', ['ex.march', 'ex.glute-bridge', 'ex.bird-dog', 'ex.squat']],
            ['sun', ['ex.bird-dog', 'ex.glute-bridge', 'ex.march', 'ex.squat']],
        ])
        expect(
            rules.review.diffs.find((d) => d.exerciseId === 'ex.squat')
        ).toMatchObject({
            decision: { ruleId: 'resume-after-pain' },
            after: { target: { type: 'reps', reps: 7 } },
        })
        // First an unusable answer …
        model.willAnswer(() =>
            Result.ok({ model: ANTHROPIC_DEFAULT_MODEL, json: '죄송합니다.' })
        )
        const rejected = ok(await phone.app.prepareReview.execute())
        expect(rejected.source).toBe('rules')
        expect(rejected.aiFallback).toBe('answer_rejected')
        // … then the provider cannot be reached.
        model.willAnswer(() => Result.err(new LlmError('network')))
        const failed = ok(await phone.app.prepareReview.execute())
        expect(failed.source).toBe('rules')
        expect(failed.aiFallback).toBe('llm_failed')
        for (const fallback of [rejected, failed]) {
            expect(await layoutOf(phone, fallback)).toEqual(
                await layoutOf(phone, rules)
            )
            expect(goalFacts(fallback)).toEqual(goalFacts(rules))
            expect(fallback.feedback).toEqual(rules.feedback)
            expect(fallback.aiReasons.size).toBe(0)
        }
        // The rules keep the user's schedule (the AI's Sunday).
        expect(failed.plan.plannedDays()).toEqual(['mon', 'wed', 'sun'])
        expect(model.requests).toHaveLength(3)
        ok(await phone.app.acceptReview.execute(failed))
    })

    it('Sun 12-20 — the backup offered after the review never holds the key', async () => {
        const exported = ok(await phone.app.exportBackup.execute())
        const text = phone.process.backupFiles.written.get(
            exported.file.fileName
        )!
        expect(text).not.toContain(API_KEY)
        expect(text).not.toContain(ANTHROPIC_SECRET_KEY)
        const backup = JSON.parse(text) as {
            data: { settings: { key: string }[] }
        }
        const settingKeys = backup.data.settings.map((row) => row.key)
        expect(settingKeys).toContain('ai.provider')
        const policy = new SecretKeyPolicy()
        expect(settingKeys.filter((key) => policy.isSecret(key))).toEqual([])
        // The key is still on this phone, where it belongs.
        expect(ok(await phone.app.aiConnection.execute()).connected).toBe(true)

        // On a new phone the provider choice comes back, the key does not.
        const newPhone = await Phone.open({
            name: 'ai-new',
            date: '2026-12-20',
            time: '21:00',
            llm: new FakeProviders(
                () =>
                    new FakeModel(
                        'anthropic',
                        () => newPhone.process.secrets,
                        ANTHROPIC_SECRET_KEY
                    )
            ),
        })
        try {
            newPhone.process.backupFiles.nextPick = text
            ok(await newPhone.app.importBackup.execute())
            expect(ok(await newPhone.app.aiConnection.execute())).toEqual({
                provider: 'anthropic',
                model: ANTHROPIC_DEFAULT_MODEL,
                connected: false,
            })
        } finally {
            await newPhone.close()
        }
    })
})
