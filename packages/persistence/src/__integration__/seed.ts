import type { SqlDatabase } from '../sql/sql-database'
import { createRepositories } from '../repositories'
import {
    actionPlan,
    bareSession,
    d,
    fullSession,
    pieceId,
    plan,
    profile,
    repsGoal,
    stepUpExercise,
    template,
    templateId,
    timeGoal,
    timerExercise,
} from '../__tests__/fixtures'

/** Fills every table with realistic data, optional fields both present and absent. */
export async function seedEverything(db: SqlDatabase): Promise<void> {
    await db.transaction(async (tx) => {
        const repos = createRepositories(tx)
        await repos.profile.save(profile())
        const plank = timerExercise()
        const stepUp = stepUpExercise()
        const squat = timerExercise('ex.squat', {
            name: '스쿼트',
            modality: 'strength',
            muscles: [{ group: 'quads', weight: 1 }],
            loads: ['knee'],
        })
        await repos.exercises.save(plank)
        await repos.exercises.save(stepUp)
        await repos.exercises.save(squat)
        await repos.templates.save(template())
        await repos.templates.save(
            template()
                .nextVersion({
                    id: templateId('tpl.step-up.2'),
                    frames: new Float32Array(0),
                })
                .unwrap()
        )
        await repos.exercises.archive(squat.id)

        const v1 = timeGoal(plank, 'sp.plank.1', '2026-03-01')
        const v2 = v1
            .revise(
                pieceId('sp.plank.2'),
                { target: { type: 'time', seconds: 35 } },
                { validFrom: d('2026-03-08'), source: 'rule', reason: '+5초' },
                plank
            )
            .unwrap()
        const v3 = v2
            .revise(
                pieceId('sp.plank.3'),
                { sets: 4 },
                { validFrom: d('2026-03-08'), source: 'ai' },
                plank
            )
            .unwrap()
        for (const piece of [
            v1,
            v2,
            v3,
            repsGoal(stepUp, 'sp.step.1', '2026-03-01'),
            timeGoal(squat, 'sp.squat.1', '2026-02-01'),
        ])
            await repos.setPieces.save(piece)

        await repos.plans.save(
            plan(
                'plan.w1',
                '2026-03-02',
                'active',
                { mon: [pieceId('sp.step.1'), pieceId('sp.plank.1')] },
                '첫 주: 2일'
            )
        )
        await repos.plans.save(plan('plan.w0', '2026-02-23', 'archived'))
        await repos.plans.save(
            plan('plan.w2', '2026-03-09', 'proposed', {
                tue: [pieceId('sp.plank.3')],
            })
        )
        await repos.sessions.save(fullSession())
        await repos.sessions.save(bareSession())
        await repos.actionPlans.save(actionPlan('ap.1', 'mon', '07:00'))
        await repos.actionPlans.save(
            actionPlan('ap.2', 'thu', '19:30', '회사 휴게실')
        )
        await repos.settings.set('ai.provider', 'openrouter')
        await repos.settings.set('policy.overrides', '{"deloadAfter":3}')
    })
    // Planted directly, as a hypothetical older build might have done: must never
    // leave the device in a backup.
    for (const key of ['secret.openai', 'ai.apiKey', 'OPENROUTER_TOKEN'])
        await db.run('INSERT INTO settings (key, value) VALUES (?, ?)', [
            key,
            'sk-live-123',
        ])
}

/** Every table's raw rows, for byte-level equality between databases. */
export async function dumpTables(db: SqlDatabase) {
    const tables = [
        'profile',
        'exercises',
        'motion_templates',
        'set_pieces',
        'week_plans',
        'week_plan_items',
        'sessions',
        'set_logs',
        'action_plans',
        'settings',
    ]
    const out: Record<string, unknown[]> = {}
    for (const table of tables)
        out[table] = (await db.all(`SELECT * FROM ${table}`)).map((row) => ({
            ...row,
        }))
    return out
}
