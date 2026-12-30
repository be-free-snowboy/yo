import { describe, expect, it } from 'vitest'
import { FormMonitor } from '../form/form-monitor'
import { formProfileFor } from '../form/form-profile'
import { SelfReference } from '../form/self-reference'
import { BodyModel, SeededRandom, SideCamera, Squat } from '../testing'

function judgeAll(first: (number | null)[], then: (number | null)[]) {
    const own = new SelfReference()
    for (const v of first) expect(own.judge(v)).toBe('ok')
    return then.map((v) => own.judge(v))
}

describe('SelfReference', () => {
    it('speaks about a change that is larger than the user wobbles', () => {
        expect(judgeAll([30, 31, 29, 30], [33, 34, 36, 45])).toEqual([
            'ok',
            'ok',
            'off',
            'off',
        ])
    })

    it('allows more to someone who wobbles more', () => {
        expect(judgeAll([25, 35, 27, 33], [40, 45])).toEqual(['ok', 'off'])
    })

    it('stays silent when the first repetitions disagree', () => {
        expect(judgeAll([10, 30, 20, 40], [80])).toEqual(['unseen'])
    })

    it('needs three clear repetitions of the first four', () => {
        expect(judgeAll([30, null, 30, 30], [50])).toEqual(['off'])
        expect(judgeAll([30, null, null, 30], [50])).toEqual(['unseen'])
    })

    it('never guesses what it cannot see, and never minds better form', () => {
        expect(judgeAll([30, 30, 30, 30], [null, 5])).toEqual(['unseen', 'ok'])
    })

    it('starts over after the user left the picture', () => {
        const own = new SelfReference()
        for (const v of [30, 30, 30, 30]) own.judge(v)
        expect(own.judge(50)).toBe('off')
        own.forget()
        for (const v of [50, 50, 50, 50]) expect(own.judge(v)).toBe('ok')
        expect(own.judge(50)).toBe('ok')
    })
})

describe('FormMonitor compared with the first repetitions', () => {
    /** Squats at 24 fps whose extra forward lean is given per repetition, in degrees. */
    function squats(extra: readonly number[]) {
        const model = new BodyModel()
        const camera = new SideCamera()
        const squat = new Squat()
        const noise = new SeededRandom(7)
        const monitor = new FormMonitor(formProfileFor('squat'))
        const issues: (readonly string[])[] = []
        let at = 0
        for (const more of extra) {
            const wobble = (noise.next() - 0.5) * 4
            for (let i = 0; i < 60; i++) {
                const p = i / 60
                const pose = squat.at(model, p)
                const hipDrop = squat.rest(model).hip.y - pose.hip.y
                const progress = hipDrop / squat.depth
                const lean =
                    pose.trunkLean +
                    ((more + wobble) * progress * Math.PI) / 180
                const landmarks = model
                    .joints({ ...pose, trunkLean: lean })
                    .map((j) => camera.project(j, 0.99))
                const review = monitor.observe(
                    { timestampMs: at, landmarks, aspectRatio: 9 / 16 },
                    { progress, mark: 0.6 }
                )
                if (review) issues.push(review.issues)
                at += 1000 / 24
            }
        }
        return issues
    }

    it('says nothing about a set that stays the same', () => {
        expect(squats(Array(12).fill(0)).flat()).toEqual([])
    })

    it('notices a trunk that sinks forward as the set goes on, within the absolute limit', () => {
        const issues = squats([0, 0, 0, 0, 0, 0, 15, 15, 15])
        expect(issues.slice(0, 6).flat()).toEqual([])
        expect(issues.slice(6)).toEqual([['trunk'], ['trunk'], ['trunk']])
    })
})
