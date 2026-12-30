"""Fits a body with fixed bones and planted feet to what the pose model saw, frame by frame.

The idea of pinning feet that are in contact comes from animation clean-up (D. Holden,
GenoView-InverseKinematics). The method and the code here are our own: that project edits
finished animation, this one weighs the picture, the model's 3D guess, bone lengths and
contact against each other, and never looks ahead.
"""
import numpy as np

# Shoulders, elbows, wrists, hips, knees, ankles: left, right.
JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
BONES = [(0, 2), (1, 3), (2, 4), (3, 5), (6, 8), (7, 9), (8, 10), (9, 11),
         (0, 6), (1, 7), (6, 7), (0, 1), (0, 7), (1, 6)]
SAME = [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 6, 7, 7]  # left and right bones are equally long
ANKLES = (10, 11)
PIXEL, SHAPE, DEPTH, BONE, TRUNK, SMOOTH, PLANT = 0.010, 0.05, 0.10, 0.004, 0.03, 0.05, 0.01
STEPS = 3


def filled(x):
    """Frames without a body repeat the last one that had it."""
    seen = ~np.isnan(x.reshape(len(x), -1)[:, 0])
    last = np.maximum.accumulate(np.where(seen, np.arange(len(x)), 0))
    last[last < np.flatnonzero(seen)[0]] = np.flatnonzero(seen)[0]
    return x[last]


def bone_lengths(world):
    """Metres, from the model's 3D points of a reference set; one per bone in BONES."""
    w = filled(world)[:, JOINTS]
    each = np.array([np.median(np.linalg.norm(w[:, a] - w[:, b], axis=-1)) for a, b in BONES])
    kind = np.array(SAME)
    return np.array([each[kind == k].mean() for k in kind])


def fit(rays, world, visible, focal, lengths, planted=ANKLES):
    """Joint positions (n, 12, 3) in the camera's frame, metres.

    rays: (n, 33, 2) picture points as x/z, y/z; world: the model's 3D points;
    focal: focal length in picture heights.
    """
    u, w = filled(rays)[:, JOINTS], filled(world)[:, JOINTS]
    seen = np.clip(filled(visible)[:, JOINTS], 0.05, 1)
    n = len(JOINTS)
    hips = lambda q: (q[6] + q[7]) / 2  # noqa: E731
    centre = np.eye(n)
    centre[:, [6, 7]] -= 0.5
    pinned = np.zeros(n)
    pinned[list(planted)] = PLANT**-2
    eye = np.eye(3)
    out = np.zeros((len(u), n, 3))
    x = before = anchor = None
    for t in range(len(u)):
        shape = w[t] - hips(w[t])
        if x is None:  # Put the model's own guess where the picture shows it.
            g = np.zeros((2 * n, 3))
            g[0::2, 0] = g[1::2, 1] = 1
            g[0::2, 2], g[1::2, 2] = -u[t, :, 0], -u[t, :, 1]
            h = (u[t] * shape[:, 2:] - shape[:, :2]).ravel()
            x = before = shape + np.linalg.solve(g.T @ g, g.T @ h)
            guess = x
        else:
            guess = x + 0.8 * (x - before)
            before = x
        x = guess.copy()
        for _ in range(STEPS):
            hess, grad = np.zeros((n, 3, n, 3)), np.zeros((n, 3))
            z = np.maximum(x[:, 2], 0.3)
            r = x[:, :2] / z[:, None] - u[t]
            jac = np.zeros((n, 2, 3))
            jac[:, 0, 0] = jac[:, 1, 1] = 1 / z
            jac[:, 0, 2], jac[:, 1, 2] = -x[:, 0] / z**2, -x[:, 1] / z**2
            off = np.linalg.norm(r, axis=-1) * focal / PIXEL
            weight = seen[t] * (focal / PIXEL) ** 2 / (1 + (off / 3) ** 2)
            each = np.arange(n)
            hess[each, :, each] += np.einsum("j,jki,jkl->jil", weight, jac, jac)
            grad += np.einsum("j,jki,jk->ji", weight, jac, r)
            d = x - hips(x) - shape
            stiff = np.array([SHAPE, SHAPE, DEPTH]) ** -2.0
            coupling = np.einsum("j,jk,jl->kl", seen[t], centre, centre)
            for c in range(3):
                hess[:, c, :, c] += coupling * stiff[c]
            grad += np.einsum("jk,j,ji->ki", centre, seen[t], d) * stiff
            if t:
                hess[each, :, each] += eye * SMOOTH**-2
                grad += (x - guess) * SMOOTH**-2
                hess[each, :, each] += pinned[:, None, None] * eye
                grad += (x - anchor) * pinned[:, None]
            for b, (i, j) in enumerate(BONES):
                e = x[i] - x[j]
                size = np.linalg.norm(e)
                e = e / size
                k = (BONE if b < 8 else TRUNK) ** -2.0
                block, pull = np.outer(e, e) * k, e * (size - lengths[b]) * k
                hess[i, :, i] += block
                hess[j, :, j] += block
                hess[i, :, j] -= block
                hess[j, :, i] -= block
                grad[i] += pull
                grad[j] -= pull
            x = x - np.linalg.solve(hess.reshape(3 * n, 3 * n) + np.eye(3 * n) * 1e-3, grad.ravel()).reshape(n, 3)
        out[t] = x
        anchor = out[max(0, t - 15) : t + 1].mean(0) if t < 8 else anchor * 0.98 + x * 0.02
    return out


def knee(points, side):
    """Knee angle over time in degrees; side 0 is left."""
    a, b, c = (points[:, i + side] for i in (6, 8, 10))
    p, q = a - b, c - b
    cos = (p * q).sum(-1) / np.linalg.norm(p, axis=-1) / np.linalg.norm(q, axis=-1)
    return np.degrees(np.arccos(np.clip(cos, -1, 1)))
