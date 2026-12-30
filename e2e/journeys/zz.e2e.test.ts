import { it } from 'vitest'
import { ExerciseLibrary } from '@yo/domain'
import { CameraSetTracker, FormMonitor, FramingMonitor, SetCalibrator, formProfileFor } from '@yo/motion'
import { recording } from '../harness/recordings'
const lib = new ExerciseLibrary()
it('explore', () => {
  for (const n of ['squat-first-set','squat-shallow','squat-lean','squat-walk-off','squat-dark','step-up','stand-still']) {
    const key = n === 'step-up' ? 'step-up' : 'squat'
    const starter = lib.all().find((e) => e.key === key)!.starter!
    const rec = recording(n); const fr = rec.frames()
    const cal = new SetCalibrator(starter); const framing = new FramingMonitor(formProfileFor(key).posture)
    let tracker: CameraSetTracker | undefined; let form = new FormMonitor(formProfileFor(key))
    const log: string[] = []; let issue: unknown = 'x'; let seen = -1
    const t0 = performance.now()
    for (const f of fr) {
      const s = framing.update(f); if (s.issue !== issue) { issue = s.issue; log.push(`${(f.timestampMs/1000).toFixed(1)}:${issue}`) }
      if (!tracker) {
        const d = cal.observe(f); if (cal.seen !== seen) { seen = cal.seen; log.push(`${(f.timestampMs/1000).toFixed(1)} seen${seen}`) }
        if (d) { tracker = new CameraSetTracker({...d}, 10); const reviews=[]; for (const k of cal.frames) { tracker.ingest(k); const r=form.observe(k, tracker.level); if(r) reviews.push(`${r.peak.toFixed(2)}/${r.durationMs}/${r.issues}`) } log.push(`${(f.timestampMs/1000).toFixed(1)} CAL n=${tracker.count} [${d.thresholds.low.toFixed(1)},${d.thresholds.high.toFixed(1)}] r${d.refRange.toFixed(1)} ${reviews.join(' ')}`) }
        continue }
      for (const e of tracker.ingest(f)) if (['rep','rejected','stopped','status','unreliable'].includes(e.type)) log.push(`${(f.timestampMs/1000).toFixed(1)} ${e.type}${'count' in e ? e.count : ''}${'reason' in e ? e.reason : ''}${'status' in e ? e.status:''}`)
      const r = form.observe(f, tracker.level); if (r) log.push(`${(f.timestampMs/1000).toFixed(1)} REV ${r.peak.toFixed(2)} ${r.durationMs} ${r.issues}`)
    }
    process.stderr.write(`\n== ${n} truth ${rec.reps.length} (${rec.reps.filter(r=>r.full).length} full) → ${tracker?.count}  ${(performance.now()-t0).toFixed(0)}ms\n` + log.join(' | ')+'\n')
  }
})
