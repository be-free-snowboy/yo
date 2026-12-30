/**
 * Scripted sessions for the drawn person. Each scenario returns its length, the pose and
 * camera placement at any moment, and the ground truth: every excursion with when it ends
 * and whether it is a full repetition.
 */
const deg = (x) => (x * Math.PI) / 180
const clamp = (t) => Math.min(1, Math.max(0, t))
const smooth = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t))
const plateau = (p, a, b, c, d) =>
    p < b
        ? smooth((p - a) / (b - a))
        : p <= c
          ? 1
          : 1 - smooth((p - c) / (d - c))

const VIEW = { scale: 0.42, ground: 0.93, x: 0.02, turn: 0.35, light: 1 }

const standing = (m) => ({
    hip: { x: 0, y: m.standingHipHeight() },
    trunkLean: deg(3),
    leftAnkle: { x: 0.02, y: m.dims.ankleHeight },
    rightAnkle: { x: -0.02, y: m.dims.ankleHeight },
    leftArm: deg(5),
    rightArm: deg(5),
    leftElbow: deg(10),
    rightElbow: deg(10),
})

const squat = (m, p, { depth = 0.4, lean = 0 } = {}) => {
    const down = plateau(p, 0, 0.42, 0.52, 0.95)
    const base = standing(m)
    return {
        ...base,
        hip: { x: -0.2 * down * (depth / 0.4), y: base.hip.y - depth * down },
        trunkLean: deg(3 + (30 + lean) * down),
        leftArm: deg(5 + 80 * down),
        rightArm: deg(5 + 80 * down),
    }
}

const stepUp = (m, p, { box = 0.2 } = {}) => {
    const base = standing(m)
    const rise = plateau(p, 0.15, 0.45, 0.55, 0.85)
    const lead = plateau(p, 0, 0.15, 0.85, 1)
    const trail = plateau(p, 0.3, 0.45, 0.55, 0.7)
    const ah = m.dims.ankleHeight
    const arc = (a, b) =>
        p > a && p < b ? Math.sin(((p - a) / (b - a)) * Math.PI) * 0.12 : 0
    return {
        ...base,
        hip: { x: rise * 0.3, y: base.hip.y + rise * box },
        trunkLean: deg(3 + 12 * Math.sin(Math.PI * rise)),
        leftAnkle: {
            x: 0.02 + lead * 0.3,
            y: ah + lead * box + arc(0, 0.15) + arc(0.85, 1),
        },
        rightAnkle: {
            x: -0.02 + trail * 0.3,
            y: ah + trail * box + arc(0.3, 0.45) + arc(0.55, 0.7),
        },
    }
}

/** A list of timed segments, played one after the other. */
function script(m, segments) {
    let end = 0
    const plan = []
    const reps = []
    for (const s of segments) {
        const count = s.count ?? 1
        for (let i = 0; i < count; i++) {
            plan.push({ ...s, from: end, to: end + s.ms })
            end += s.ms
            if (s.move === 'squat' || s.move === 'step')
                reps.push({
                    end,
                    full: s.full ?? true,
                    ...(s.tag ? { tag: s.tag } : {}),
                })
            if (s.pause) {
                plan.push({
                    move: 'still',
                    view: s.view,
                    from: end,
                    to: end + s.pause,
                })
                end += s.pause
            }
        }
    }
    let last = VIEW
    for (const s of plan) {
        s.start = last
        s.end = { ...last, ...(s.view ?? {}) }
        last = s.end
    }
    return {
        ms: end,
        reps,
        at(t) {
            const s = plan.find((x) => t < x.to) ?? plan.at(-1)
            const p = clamp((t - s.from) / (s.to - s.from))
            const k = smooth(Math.min(1, (t - s.from) / 1200))
            const view = Object.fromEntries(
                Object.keys(VIEW).map((key) => [
                    key,
                    s.start[key] + (s.end[key] - s.start[key]) * k,
                ])
            )
            // Nobody stands perfectly still.
            view.x += Math.sin(t / 900) * 0.004
            if (s.move === 'away') return { view }
            const pose =
                s.move === 'squat'
                    ? squat(m, p, s)
                    : s.move === 'step'
                      ? stepUp(m, p, s)
                      : standing(m)
            return { pose, view }
        },
    }
}

const still = (ms, view) => ({ move: 'still', ms, ...(view ? { view } : {}) })
const squats = (count, o = {}) => ({
    move: 'squat',
    count,
    ms: 2400,
    pause: 350,
    ...o,
})
const steps = (count, o = {}) => ({
    move: 'step',
    count,
    ms: 2300,
    pause: 300,
    ...o,
})

export const SCENARIOS = {
    /** The first set of an exercise: walk in too close, step back, stand, ten squats. */
    'squat-first-set': (m) =>
        script(m, [
            { move: 'away', ms: 1500 },
            still(4000, { scale: 0.75, ground: 1.18 }),
            still(6500, { scale: 0.42, ground: 0.93 }),
            squats(10),
            still(5000),
        ]),
    'squat-shallow': (m) =>
        script(m, [
            still(5500),
            squats(6),
            squats(3, { depth: 0.2, tag: 'depth' }),
            squats(2, { depth: 0.09, full: false, tag: 'depth' }),
            squats(4),
            still(5000),
        ]),
    'squat-lean': (m) =>
        script(m, [
            still(5500),
            squats(5),
            squats(4, { lean: 45, tag: 'trunk' }),
            squats(3),
            still(5000),
        ]),
    'squat-walk-off': (m) =>
        script(m, [
            still(5500),
            squats(6),
            still(1500, { x: 1.4 }),
            { move: 'away', ms: 4000 },
            still(3500, { x: 0.02 }),
            squats(4),
            still(5000),
        ]),
    'squat-dark': (m) =>
        script(m, [still(5500, { light: 0.12 }), squats(8), still(4000)]),
    'step-up': (m) => script(m, [still(5500), steps(10), still(5000)]),
    'stand-still': (m) => script(m, [still(30_000)]),
}
