import { describe, expect, it } from 'vitest'
import {
    KoreanCueCatalog,
    VoiceCuePlanner,
    WorkoutRunner,
    nativeKorean,
    sinoKorean,
} from '../index'
import { program, repsItem, timeItem } from './fixtures'

const catalog = new KoreanCueCatalog()
const plank = { exerciseId: 'ex.plank', name: '플랭크' }
const step = { exerciseId: 'ex.step-up', name: '스텝업' }

describe('Korean numerals', () => {
    it('counts reps with native words and seconds with Sino-Korean', () => {
        expect([1, 2, 3, 7, 10, 11, 20, 25, 99].map(nativeKorean)).toEqual([
            '하나',
            '둘',
            '셋',
            '일곱',
            '열',
            '열하나',
            '스물',
            '스물다섯',
            '아흔아홉',
        ])
        expect(nativeKorean(100)).toBe('백')
        expect([0, 1, 10, 15, 30, 111, 2024].map(sinoKorean)).toEqual([
            '영',
            '일',
            '십',
            '십오',
            '삼십',
            '백십일',
            '이천이십사',
        ])
        expect(() => nativeKorean(0)).toThrow(RangeError)
        expect(() => sinoKorean(10_000)).toThrow(RangeError)
        expect(() => sinoKorean(1.5)).toThrow(RangeError)
    })
})

describe('KoreanCueCatalog', () => {
    it('speaks the spec sentences verbatim', () => {
        expect(
            catalog.setStart(plank, 2, { type: 'time', seconds: 40 }).text
        ).toBe('플랭크, 2세트 시작. 40초.')
        expect(catalog.setStart(step, 1, { type: 'reps', reps: 15 }).text).toBe(
            '스텝업, 1세트 시작. 15회.'
        )
        expect(catalog.rest(30, step).text).toBe('휴식 30초. 다음은 스텝업.')
        expect(catalog.rest(30, undefined).text).toBe('휴식 30초.')
        expect(catalog.finish(6, 6).text).toBe(
            '오늘 운동 끝. 목표 6개 중 6개 완료.'
        )
        expect(catalog.rep(7).text).toBe('일곱')
        expect(catalog.outOfFrame().text).toBe('화면 안으로 들어와 주세요.')
        expect(catalog.cameraFallback().priority).toBe('high')
        expect(catalog.countdown(3)).toMatchObject({
            text: '3',
            priority: 'high',
        })
        expect(Object.isFrozen(catalog.half())).toBe(true)
        expect(
            [
                catalog.prepare(plank),
                catalog.secondsLeft(10),
                catalog.lastReps(3),
                catalog.paused(),
                catalog.resumed(),
            ].map((c) => c.text)
        ).toEqual([
            '플랭크, 준비.',
            '10초 남았어요.',
            '마지막 3회.',
            '일시정지.',
            '다시 시작.',
        ])
    })

    it('has a pre-rendered clip for every clip a planned workout can play (ADR 0005)', () => {
        const manifest = catalog.manifest({
            subjects: [plank, step],
            amounts: [
                { type: 'time', seconds: 40 },
                { type: 'reps', reps: 15 },
            ],
            restSeconds: [30],
            maxSets: 3,
            maxReps: 20,
        })
        const ids = new Set(manifest.map((c) => c.id))
        expect(ids.size).toBe(manifest.length)
        const cues = [
            catalog.prepare(plank),
            catalog.setStart(plank, 3, { type: 'time', seconds: 40 }),
            catalog.setStart(step, 1, { type: 'reps', reps: 15 }),
            catalog.half(),
            catalog.secondsLeft(10),
            catalog.countdown(1),
            catalog.rest(30, step),
            catalog.finish(4, 6),
            catalog.rep(20),
            catalog.lastReps(3),
            catalog.outOfFrame(),
            catalog.cameraFallback(),
            catalog.paused(),
            catalog.resumed(),
        ]
        const missing = cues
            .flatMap((c) => c.clips)
            .filter((id) => !id.startsWith('sfx.') && !ids.has(id))
        expect(missing).toEqual([])
        expect(manifest.find((c) => c.id === 'rep.7')?.text).toBe('일곱')
    })
})

describe('VoiceCuePlanner', () => {
    it('schedules start, half, 10 s left and 3-2-1 for a timed set, from absolute times', () => {
        const p = program(
            timeItem('plank', 40, 2, 30),
            repsItem('step-up', 15, 1, 30)
        )
        const runner = new WorkoutRunner(p)
        const planner = new VoiceCuePlanner(catalog, p)
        const prepare = planner.plan(runner.start(0).unwrap(), 0)
        expect(prepare.map((c) => [c.at, c.cue.text])).toEqual([
            [0, '플랭크, 준비.'],
            [1000, '2'],
            [2000, '1'],
        ])
        const work = planner.plan(runner.advance(3000), 3000)
        expect(work.map((c) => [c.at, c.cue.text])).toEqual([
            [3000, '플랭크, 1세트 시작. 40초.'],
            [23_000, '절반 지났어요.'],
            [33_000, '10초 남았어요.'],
            [40_000, '3'],
            [41_000, '2'],
            [42_000, '1'],
        ])
        const rest = planner.plan(runner.advance(43_000), 43_000)
        expect(rest[0]?.cue.text).toBe('휴식 30초.')
        runner.advance(73_000)
        const toStep = planner.plan(runner.advance(113_000), 113_000)
        expect(toStep[0]?.cue.text).toBe('휴식 30초. 다음은 스텝업.')
        const stepWork = planner.plan(runner.advance(143_000), 143_000)
        // Camera sets have no deadline: only the start cue.
        expect(stepWork.map((c) => c.cue.text)).toEqual([
            '스텝업, 1세트 시작. 15회.',
        ])
        const end = planner.plan(
            runner
                .completeSet({ achieved: 15, countedBy: 'camera' }, 180_000)
                .unwrap(),
            180_000
        )
        expect(end.at(-1)?.cue.text).toBe('오늘 운동 끝. 목표 3개 중 3개 완료.')
    })

    it('does not stack the half and 10 s cues in short sets, and re-plans only what is ahead after resume', () => {
        const p = program(timeItem('plank', 20, 1, 0))
        const runner = new WorkoutRunner(p, { prepareMs: 0 })
        const planner = new VoiceCuePlanner(catalog, p)
        const start = planner.plan(runner.start(0).unwrap(), 0)
        expect(start.map((c) => c.cue.key)).toEqual([
            'setStart',
            'half',
            'countdown',
            'countdown',
            'countdown',
        ])
        const paused = planner.plan(runner.pause(12_000).unwrap(), 12_000)
        expect(paused.map((c) => c.cue.text)).toEqual(['일시정지.'])
        const resumed = planner.plan(runner.resume(30_000).unwrap(), 30_000)
        // 8 s were left: "다시 시작." then only the countdown, no repeated start announcement.
        expect(resumed.map((c) => [c.at, c.cue.text])).toEqual([
            [30_000, '다시 시작.'],
            [35_000, '3'],
            [36_000, '2'],
            [37_000, '1'],
        ])
        const ended = planner.plan(runner.end(31_000).unwrap(), 31_000)
        expect(ended.some((c) => c.cue.key === 'finish')).toBe(false)
    })

    it('counts reps aloud and warns before the last three', () => {
        const p = program(repsItem('squat', 10))
        const planner = new VoiceCuePlanner(catalog, p)
        expect(planner.forRep(6, 10).map((c) => c.text)).toEqual(['여섯'])
        expect(planner.forRep(7, 10).map((c) => c.text)).toEqual([
            '일곱',
            '마지막 3회.',
        ])
        expect(planner.forRep(0, 10)).toEqual([])
        const quiet = new VoiceCuePlanner(catalog, p, {
            countReps: false,
            lastReps: 0,
        })
        expect(quiet.forRep(7, 10)).toEqual([])
        expect(planner.outOfFrame().key).toBe('outOfFrame')
        expect(planner.cameraFallback().key).toBe('cameraFallback')
    })
})

describe('voice manifest from the program (trial #2, m3)', () => {
    it('covers every clip the planner can schedule, including long rep counts and finish lines', () => {
        const p = program(
            timeItem('plank', 40, 3, 30),
            repsItem('step-up', 40, 2, 45)
        )
        const planner = new VoiceCuePlanner(catalog, p, { secondsLeft: 15 })
        const ids = new Set(planner.manifest().map((c) => c.id))
        const runner = new WorkoutRunner(p)
        const cues = [
            ...planner.plan(runner.start(0).unwrap(), 0),
            ...planner.plan(runner.advance(3000), 3000),
            ...planner.plan(runner.advance(43_000), 43_000),
        ].map((c) => c.cue)
        cues.push(
            ...planner.forRep(80, 40),
            catalog.finish(5, 5),
            catalog.finish(0, 5),
            planner.targetReached()
        )
        const missing = cues
            .flatMap((c) => c.clips)
            .filter((id) => !id.startsWith('sfx.') && !ids.has(id))
        expect(missing).toEqual([])
        expect(planner.maxRepClip()).toBe(80)
        expect(planner.forRep(81, undefined)[0]?.clips).toEqual([])
        expect(ids.has('left.15')).toBe(true)
        // Linear, not quadratic: one clip per count.
        expect(
            [...ids].filter((id) => id.startsWith('count.gae.'))
        ).toHaveLength(6)
    })
})
