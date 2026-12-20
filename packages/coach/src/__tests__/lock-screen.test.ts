import { describe, expect, it } from 'vitest'
import {
    LockScreenProjection,
    PHASE_END_ID_PREFIX,
    PhaseEndSchedule,
    WorkoutRunner,
} from '../index'
import { program, repsItem, timeItem } from './fixtures'

describe('LockScreenProjection', () => {
    it('gives the OS a deadline to count down to, and the remaining time while paused', () => {
        const runner = new WorkoutRunner(
            program(timeItem('plank', 40, 2, 30), repsItem('step-up', 10, 1))
        )
        const lock = new LockScreenProjection()
        expect(lock.project(runner, 0)).toBeUndefined()
        runner.start(0)
        expect(lock.project(runner, 1000)).toMatchObject({
            title: '준비',
            phase: 'prepare',
            endsAt: 3000,
            subtitle: '1/2세트',
        })
        runner.advance(3000)
        expect(lock.project(runner, 4000)).toMatchObject({
            title: '플랭크',
            phase: 'work',
            endsAt: 43_000,
            plannedSets: 3,
        })
        runner.advance(43_000)
        expect(lock.project(runner, 44_000)).toMatchObject({
            title: '휴식',
            subtitle: '다음: 플랭크 2/2세트',
            endsAt: 73_000,
            completedSets: 1,
        })
        runner.pause(50_000)
        const paused = lock.project(runner, 51_000)
        expect(paused).toMatchObject({
            title: '일시정지',
            phase: 'paused',
            pausedRemainingMs: 23_000,
        })
        expect(paused?.endsAt).toBeUndefined()
        runner.resume(51_000)
        runner.advance(200_000)
        // Camera set: no deadline.
        expect(lock.project(runner, 200_000)).toMatchObject({
            title: '스텝업',
            phase: 'work',
        })
        expect(lock.project(runner, 200_000)?.endsAt).toBeUndefined()
        runner.end(201_000)
        expect(lock.project(runner, 201_000)).toMatchObject({
            title: '운동 완료',
            phase: 'finished',
            subtitle: '2/3세트',
        })
    })
})

describe('PhaseEndSchedule (trial #2, M2)', () => {
    const schedule = new PhaseEndSchedule()
    const at = (list: readonly { at: number }[]) => list.map((n) => n.at)

    it('pre-schedules every deadline of the timed chain so a killed app still sounds', () => {
        const runner = new WorkoutRunner(program(timeItem('plank', 30, 3, 20)))
        expect(schedule.plan(runner, 0)).toEqual([])
        runner.start(0)
        const all = schedule.plan(runner, 0)
        expect(at(all)).toEqual([
            3000, 33_000, 53_000, 83_000, 103_000, 133_000,
        ])
        expect(all.map((n) => n.title)).toEqual([
            '플랭크 시작',
            '플랭크 1세트 완료',
            '휴식 끝',
            '플랭크 2세트 완료',
            '휴식 끝',
            '오늘 운동 끝',
        ])
        expect(all[1]?.body).toBe('휴식 20초.')
        expect(all[2]?.body).toBe('플랭크 2세트를 시작하세요.')
        expect(all.at(-1)?.body).toBe('플랭크 3세트까지 모두 마쳤어요.')
        expect(new Set(all.map((n) => n.id)).size).toBe(all.length)
        expect(all.every((n) => n.id.startsWith(PHASE_END_ID_PREFIX))).toBe(
            true
        )
        runner.pause(10_000)
        expect(schedule.plan(runner, 10_000)).toEqual([])
        runner.resume(15_000)
        expect(at(schedule.plan(runner, 15_000))).toEqual([
            38_000, 58_000, 88_000, 108_000, 138_000,
        ])
    })

    it('stops the chain at a camera set, whose end depends on the user', () => {
        const runner = new WorkoutRunner(
            program(
                timeItem('plank', 30, 1, 0),
                repsItem('step-up', 10, 1),
                timeItem('bird-dog', 20, 1)
            )
        )
        runner.start(0)
        const list = schedule.plan(runner, 0)
        expect(list.map((n) => [n.at, n.title, n.body])).toEqual([
            [3000, '플랭크 시작', '1세트'],
            [33_000, '플랭크 1세트 완료', '바로 스텝업 1세트를 시작해요.'],
        ])
        runner.advance(33_000)
        expect(schedule.plan(runner, 33_000)).toEqual([])
        runner.completeSet({ achieved: 10, countedBy: 'camera' }, 60_000)
        expect(schedule.plan(runner, 60_000).map((n) => n.at)).toEqual([
            90_000, 110_000,
        ])
    })
})
