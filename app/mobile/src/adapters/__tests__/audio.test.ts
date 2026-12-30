import type { VoiceCue } from '@yo/coach'
import { CueQueue } from '../audio/cue-queue'
import { CueTimeline, type Timer } from '../audio/cue-timeline'
import { voiceClipText } from '../audio/voice-clip-texts'

const cue = (
    key: VoiceCue['key'],
    clips: string[],
    priority: VoiceCue['priority'] = 'normal'
): VoiceCue => ({
    key,
    text: key,
    clips,
    priority,
})
const library = (ids: string[]) => ({
    source: (id: string) =>
        ids.includes(id) ? ids.indexOf(id) + 1 : undefined,
})

const clip = (source: number) => ({ kind: 'clip', source })

describe('CueQueue', () => {
    it('plays clips in order and skips (but remembers) clips without audio or text', () => {
        const queue = new CueQueue(library(['a', 'c']))
        queue.push(cue('half', ['a', 'b', 'c']))
        expect([queue.next(), queue.next(), queue.next()]).toEqual([
            clip(1),
            clip(2),
            undefined,
        ])
        expect(queue.missing).toEqual(['b'])
    })

    it('lets a high-priority cue drop queued normal ones', () => {
        const queue = new CueQueue(library(['half', 'count.3', 'sfx.tick']))
        queue.push(cue('half', ['half']))
        queue.push(cue('countdown', ['count.3', 'sfx.tick'], 'high'))
        expect([queue.next(), queue.next(), queue.next()]).toEqual([
            clip(2),
            clip(3),
            undefined,
        ])
    })

    it('speaks unrendered clips from the manifest text, joined until a rendered clip', () => {
        const texts: Record<string, string> = {
            'count.3': '3',
            'set.of': '세트 중',
            'amount.reps.10': '10회.',
        }
        const queue = new CueQueue(library(['sfx.tick']), (id) => texts[id])
        queue.push(cue('countdown', ['count.3', 'sfx.tick'], 'high'))
        queue.push(cue('setStart', ['set.of', 'amount.reps.10', 'unknown']))
        expect([
            queue.next(),
            queue.next(),
            queue.next(),
            queue.next(),
        ]).toEqual([
            { kind: 'speech', text: '3' },
            clip(1),
            { kind: 'speech', text: '세트 중 10회.' },
            undefined,
        ])
        expect(queue.missing).toEqual([
            'count.3',
            'set.of',
            'amount.reps.10',
            'unknown',
        ])
    })

    it('reads the fallback text from the voice manifest', () => {
        // `pnpm check:voice` keeps the manifest in step with the coach's catalogue.
        expect(voiceClipText('amount.reps.10')).toBe('10회.')
        expect(voiceClipText('phrase.finish')).toBe('오늘 운동 끝.')
        expect(voiceClipText('no.such.clip')).toBeUndefined()
    })
})

class FakeTimer implements Timer {
    time = 0
    private tasks: { at: number; run: () => void; id: number }[] = []
    private seq = 0
    now = () => this.time
    setTimeout = (run: () => void, ms: number) => {
        const id = ++this.seq
        this.tasks.push({ at: this.time + ms, run, id })
        return id
    }
    clearTimeout = (handle: unknown) => {
        this.tasks = this.tasks.filter((t) => t.id !== handle)
    }
    advance(ms: number) {
        this.time += ms
        for (;;) {
            const due = this.tasks.find((t) => t.at <= this.time)
            if (!due) return
            this.tasks = this.tasks.filter((t) => t !== due)
            due.run()
        }
    }
}

describe('CueTimeline', () => {
    it('fires cues at their instants and drops those found stale after a suspension', () => {
        const timer = new FakeTimer()
        const fired: string[] = []
        const timeline = new CueTimeline((c) => fired.push(c.key), timer)
        timeline.add([
            { at: 1_000, cue: cue('half', []) },
            { at: 5_000, cue: cue('secondsLeft', []) },
            { at: 60_000, cue: cue('rest', []) },
        ])
        timer.advance(1_000)
        expect(fired).toEqual(['half'])
        // The app was suspended: the timer fires long after "10초 남았어요" was due.
        timer.time = 50_000
        timer.advance(10_000)
        expect(fired).toEqual(['half', 'rest'])
    })

    it('forgets every pending cue on clear (re-planned after pause, skip …)', () => {
        const timer = new FakeTimer()
        const fired: string[] = []
        const timeline = new CueTimeline((c) => fired.push(c.key), timer)
        timeline.add([{ at: 1_000, cue: cue('half', []) }])
        timeline.clear()
        timer.advance(2_000)
        expect(fired).toEqual([])
        expect(timeline.size).toBe(0)
    })
})
