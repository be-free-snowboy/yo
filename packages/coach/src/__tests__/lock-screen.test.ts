import { describe, expect, it } from 'vitest'
import { LockScreenProjection, PhaseEndSchedule, WorkoutRunner } from '../index'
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

describe('PhaseEndSchedule', () => {
    it('pre-schedules one notification at the end of every timed phase', () => {
        const runner = new WorkoutRunner(
            program(timeItem('plank', 40, 2, 30), repsItem('step-up', 10, 1))
        )
        const schedule = new PhaseEndSchedule()
        expect(schedule.plan(runner, 0)).toEqual([])
        runner.start(0)
        expect(schedule.plan(runner, 0)).toEqual([
            {
                id: 'yo.phase-end',
                at: 3000,
                title: '플랭크 시작',
                body: '1세트',
            },
        ])
        runner.advance(3000)
        expect(schedule.plan(runner, 3000)[0]).toMatchObject({
            at: 43_000,
            title: '플랭크 1세트 완료',
        })
        runner.advance(43_000)
        expect(schedule.plan(runner, 43_000)[0]).toMatchObject({
            at: 73_000,
            title: '휴식 끝',
            body: '플랭크 2세트를 시작하세요.',
        })
        runner.pause(50_000)
        expect(schedule.plan(runner, 50_000)).toEqual([])
        runner.resume(50_000)
        runner.advance(200_000)
        expect(schedule.plan(runner, 200_000)).toEqual([])
    })
})
