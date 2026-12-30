"""A three-dimensional person for MuJoCo's renderer, posed from joint positions.

Metres; x forward, y to the person's left, z up. Every limb is a rigid part between two
joints, so bone lengths are fixed. Clothes, skin, room and light vary with the seed.
"""
import numpy as np

JOINTS = ("pelvis chest neck head shoulderL shoulderR elbowL elbowR wristL wristR "
          "hipL hipR kneeL kneeR ankleL ankleR toeL toeR").split()
#        part        from        to        radius at the ends (m)
LIMBS = [
    ("thighL", "hipL", "kneeL", 0.085, 0.060), ("thighR", "hipR", "kneeR", 0.085, 0.060),
    ("shinL", "kneeL", "ankleL", 0.058, 0.040), ("shinR", "kneeR", "ankleR", 0.058, 0.040),
    ("upperL", "shoulderL", "elbowL", 0.052, 0.042), ("upperR", "shoulderR", "elbowR", 0.052, 0.042),
    ("foreL", "elbowL", "wristL", 0.040, 0.028), ("foreR", "elbowR", "wristR", 0.040, 0.028),
]


class Body:
    """Bone lengths of one person, in metres."""

    def __init__(self, rng):
        h = rng.normal(1.70, 0.08)
        s = lambda mean: h * mean * rng.normal(1, 0.03)  # noqa: E731
        self.height = h
        self.thigh, self.shin, self.foot = s(0.245), s(0.246), s(0.115)
        self.torso, self.neck, self.head = s(0.288), s(0.07), s(0.075)
        self.upper, self.fore = s(0.172), s(0.157)
        self.hips, self.shoulders = s(0.105), s(0.215)
        self.girth = rng.uniform(0.9, 1.25)
        self.ankle = 0.075


def scene(body, rng, width, height):
    g = body.girth
    skin = np.array([0.86, 0.67, 0.55]) * rng.uniform(0.45, 1.1)
    cloth = lambda: rng.uniform(0.05, 0.95, 3)  # noqa: E731
    shirt, pants, shoe, hair = cloth(), cloth(), cloth(), np.array([1, 0.9, 0.8]) * rng.uniform(0.03, 0.3)
    wall, floor = rng.uniform(0.35, 0.95, 3), rng.uniform(0.2, 0.8, 3)
    sleeves, shorts = rng.random() < 0.5, rng.random() < 0.5
    c = lambda x: " ".join(f"{v:.3f}" for v in np.clip(x, 0, 1)) + " 1"  # noqa: E731
    parts = []
    for name, _, _, r0, r1 in LIMBS:
        upper = name.startswith(("thigh", "upper"))
        color = pants if name.startswith("thigh") or (name.startswith("shin") and not shorts) else (
            shirt if (upper or sleeves) and not name.startswith("shin") else skin)
        length = {"thigh": body.thigh, "shin": body.shin, "upper": body.upper, "fore": body.fore}[name[:-1]]
        geoms = ""
        for k in range(6):  # A tapered limb from overlapping spheres and a core.
            u = k / 5
            geoms += f'<geom type="sphere" size="{(r0 + (r1 - r0) * u) * g:.4f}" pos="0 0 {(u - .5) * length:.4f}" rgba="{c(color)}"/>'
        geoms += f'<geom type="capsule" size="{(r0 + r1) / 2 * g:.4f} {length / 2:.4f}" rgba="{c(color)}"/>'
        if name.startswith("fore"):
            geoms += f'<geom type="ellipsoid" size=".035 .022 .075" pos="0 0 {length / 2 + .07:.4f}" rgba="{c(skin)}"/>'
        parts.append(f'<body name="{name}" mocap="true">{geoms}</body>')
    t, w, hw = body.torso, body.shoulders, body.hips
    parts.append(
        f'<body name="torso" mocap="true">'
        f'<geom type="ellipsoid" size="{.115 * g:.3f} {hw * .95 * g + .03:.3f} .13" pos="0 0 {-t / 2 + .02:.3f}" rgba="{c(pants)}"/>'
        f'<geom type="ellipsoid" size="{.105 * g:.3f} {w * .62 * g:.3f} {t * .42:.3f}" pos="0 0 -.02" rgba="{c(shirt)}"/>'
        f'<geom type="ellipsoid" size="{.12 * g:.3f} {w * .82:.3f} {t * .30:.3f}" pos="0 0 {t * .24:.3f}" rgba="{c(shirt)}"/>'
        f'<geom type="capsule" size=".052" fromto="0 0 {t / 2:.3f} .015 0 {t / 2 + body.neck:.3f}" rgba="{c(skin)}"/></body>'
    )
    r = body.head
    parts.append(
        f'<body name="head" mocap="true">'
        f'<geom type="ellipsoid" size="{r * .92:.3f} {r * .74:.3f} {r * 1.12:.3f}" rgba="{c(skin)}"/>'
        f'<geom type="ellipsoid" size="{r * .95:.3f} {r * .82:.3f} {r * 1.0:.3f}" pos="{-r * .16:.3f} 0 {r * .25:.3f}" rgba="{c(hair)}"/>'
        f'<geom type="ellipsoid" size=".016 .012 .02" pos="{r * .95:.3f} 0 {-r * .1:.3f}" rgba="{c(skin * .93)}"/>'
        + "".join(
            f'<geom type="sphere" size=".011" pos="{r * .84:.3f} {y * r * .33:.3f} {r * .16:.3f}" rgba=".05 .05 .05 1"/>'
            f'<geom type="ellipsoid" size=".012 .008 .026" pos="0 {y * r * .77:.3f} 0" rgba="{c(skin * .9)}"/>'
            for y in (-1, 1)
        )
        + f'<geom type="ellipsoid" size=".006 .024 .006" pos="{r * .85:.3f} 0 {-r * .5:.3f}" rgba=".55 .2 .2 1"/></body>'
    )
    for side in "LR":
        parts.append(
            f'<body name="foot{side}" mocap="true"><geom type="ellipsoid" size="{body.foot * .62:.3f} .045 .038" '
            f'pos="{body.foot * .32:.3f} 0 -.035" rgba="{c(shoe)}"/></body>'
        )
    sun = rng.uniform([-2, -3, 2.2], [3, 3, 3.2])
    furniture = "".join(
        f'<geom type="box" size="{a:.2f} {b:.2f} {h:.2f}" pos="{x:.2f} {y:.2f} {h:.2f}" rgba="{c(rng.uniform(.1, .9, 3))}"/>'
        for a, b, h, x, y in (
            (*rng.uniform([.2, .2, .2], [.5, .5, .9]), q * np.cos(f), q * np.sin(f))
            for q, f in zip(rng.uniform(2.6, 3.6, 7), rng.uniform(0, 2 * np.pi, 7))
        )
    )
    return f"""<mujoco><visual><global offwidth="{width}" offheight="{height}"/>
<headlight ambient=".35 .35 .35" diffuse=".35 .35 .35" specular="0 0 0"/><quality shadowsize="1024"/></visual>
<asset><texture name="f" type="2d" builtin="checker" rgb1="{c(floor)[:-2]}" rgb2="{c(floor * .8)[:-2]}" width="128" height="128"/>
<material name="f" texture="f" texrepeat="6 6"/></asset>
<worldbody><light pos="{sun[0]:.2f} {sun[1]:.2f} {sun[2]:.2f}" dir="{-sun[0]:.2f} {-sun[1]:.2f} {-sun[2] + 1:.2f}" diffuse=".6 .6 .6" castshadow="true"/>
<geom type="plane" size="8 8 .1" material="f"/>
<geom type="cylinder" size="4.6 1.6" pos="0 0 1.6" rgba="{c(wall)}" group="4"/>
{furniture}{''.join(parts)}</worldbody></mujoco>"""


def rotation(z, x_hint):
    """Orientation whose z axis is `z` and whose x axis leans towards `x_hint`."""
    z = z / np.linalg.norm(z)
    y = np.cross(z, x_hint)
    y = y / (np.linalg.norm(y) + 1e-9)
    return np.stack([np.cross(y, z), y, z], 1)


class Studio:
    def __init__(self, body, rng, width=360, height=480):
        import mujoco

        self.mj, self.body = mujoco, body
        self.model = mujoco.MjModel.from_xml_string(scene(body, rng, width, height))
        self.data = mujoco.MjData(self.model)
        self.renderer = mujoco.Renderer(self.model, height, width)
        self.slot = {
            self.model.body(i).name: self.model.body_mocapid[i]
            for i in range(self.model.nbody) if self.model.body_mocapid[i] >= 0
        }
        self.camera = mujoco.MjvCamera()
        self.camera.type = mujoco.mjtCamera.mjCAMERA_FREE
        self.wall = np.array([int(255 * x) for x in rng.uniform(0.35, 0.95, 3)], np.uint8)

    def place(self, name, position, matrix):
        q = np.zeros(4)
        self.mj.mju_mat2Quat(q, matrix.ravel())
        self.data.mocap_pos[self.slot[name]], self.data.mocap_quat[self.slot[name]] = position, q

    def shot(self, joints, azimuth, distance, lens, look, fovy):
        """`azimuth` 0 looks at the person's face, 90 at their left side."""
        forward = np.array([1.0, 0, 0])
        for name, a, b, *_ in LIMBS:
            z = joints[b] - joints[a]
            hint = forward if abs(z[0]) < 0.9 * np.linalg.norm(z) else np.array([0, 0, 1.0])
            self.place(name, (joints[a] + joints[b]) / 2, rotation(z, hint))
        spine = joints["chest"] - joints["pelvis"]
        across = joints["shoulderL"] - joints["shoulderR"]
        front = np.cross(across, spine)
        self.place("torso", (joints["chest"] + joints["pelvis"]) / 2, rotation(spine, front))
        gaze = joints["gaze"]
        self.place("head", joints["head"], rotation(np.cross(gaze, np.cross([0, 0, 1.0] if abs(gaze[2]) < .9 else -front, gaze)), gaze))
        for side in "LR":
            toe = joints["toe" + side] - joints["ankle" + side]
            self.place("foot" + side, joints["ankle" + side], rotation(joints["sole" + side], toe))
        self.mj.mj_forward(self.model, self.data)
        cam = self.camera
        dz = look - lens
        cam.lookat[:] = [joints["centre"][0], joints["centre"][1], look]
        cam.distance = float(np.hypot(distance, dz))
        cam.azimuth = azimuth + 180
        cam.elevation = float(np.degrees(np.arctan2(dz, distance)))
        self.model.vis.global_.fovy = fovy
        self.renderer.update_scene(self.data, cam)
        picture = self.renderer.render().copy()
        sky = (picture == 0).all(-1)
        picture[sky] = self.wall
        return picture
