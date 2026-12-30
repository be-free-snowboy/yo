# Motion data without human labelling: findings (2026-12-30)

Marks: **(a)** page read (through a fetch tool that summarises; have licences re-read before release) · **(b)** my inference · **(c)** not verified. Not legal advice.

## Bottom line

1. **(b)** No dataset covers all home exercises with correct _and_ incorrect reps under a commercial licence. The best single-person route is a **generator**: exercise spec → joint-angle keyframes on a permissive rig → randomised bodies, tempo and errors → simulated phone-pose noise. Real permissive data calibrates and tests it.
2. **(b)** "Most accurate" is only provable against marker mocap. Video-to-3D is about 4–8° off, near the phone's own 9–11° (brief). Use it as a second witness only.
3. **(b)** Automation can check that a motion is _possible and consistent_. It cannot establish that it is _correct or safe_; that comes from cited specs, and in rehab from a clinician.

## A. Rigs

| Rig                 | Licence                                                                                                             | Notes                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **SOMA-X**          | Apache-2.0, "ready for commercial use" [(a)](https://huggingface.co/nvidia/SOMA-X)                                  | 77 joints; accepts MHR/ANNY/SMPL identities; **no angle clamping**                                                |
| MHR                 | Apache-2.0 [(a)](https://github.com/facebookresearch/MHR)                                                           | 127 joints, 204 pose parameters; limits hand-defined, values not given [(a)](https://arxiv.org/html/2511.15586v3) |
| ANNY                | Apache-2.0 + CC0; its "smplx" topology is non-commercial [(a)](https://pypi.org/project/anny/)                      | 163 bones, all ages [(a)](https://arxiv.org/html/2511.03589v2)                                                    |
| SMPL-X              | No commercial use, no training for commercial use, no sharing [(a)](https://smpl-x.is.tue.mpg.de/modellicense.html) | Commercial SMPL from €1,500/yr (Micro) [(a)](https://meshcapade.com/assets/body-models)                           |
| SKEL                | "for research" [(a)](https://skel.is.tue.mpg.de/)                                                                   | Realistic DoF; exact terms (c)                                                                                    |
| Rajagopal (OpenSim) | "MIT Use Agreement" [(a)](https://simtk.org/home/full_body)                                                         | Variant reaches 120° hip / 140° knee, licence not shown [(a)](https://simtk.org/projects/model-high-flex)         |
| **MyoSim** (MuJoCo) | Apache-2.0 [(a)](https://raw.githubusercontent.com/MyoHub/myo_sim/main/README.md)                                   | Has numeric joint ranges                                                                                          |

GHUM terms: (c). **Trap.** MyoSim 0.3.0's MyoLegs caps the knee at 120° and dorsiflexion at 30° (I read the XML in the [package](https://pypi.org/project/myo-sim/)). Healthy adults average ~123° knee in a deep squat [(a)](https://www.mdpi.com/2076-3417/13/12/7285/html) and 30.5±4.5° dorsiflexion in a single-leg squat [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC4641539). Literal model limits would reject normal reps; use soft, exercise-specific limits **(b)**.

**33 BlazePose points → rig (b):** feasible by inverse kinematics with fixed bone lengths. Long-bone axial rotation, spine shape and scapula are not observable; store them as "unknown", not as values.

## B. Datasets

| Set                     | Content                                                                                                                     | Wrong reps?                                   | Truth                                                                              | Commercial?                                                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **UI-PRMD**             | 10 people × 10 rehab moves × 10 reps: squat, lunges, sit-to-stand, shoulder                                                 | **Yes**, as many again                        | Vicon, 39 markers, 100 Hz [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC5773117/) | **Yes, PDDL** [(a)](https://webpages.uidaho.edu/ui-prmd/)                                                               |
| **Mendeley 7-exercise** | 26 people; squat, push-up, row, press, curl…; 3 views                                                                       | **Yes**                                       | Video only                                                                         | **Yes, CC BY 4.0** [(a)](https://data.mendeley.com/datasets/kgbb3yn47p/3)                                               |
| IntelliRehabDS          | 15 patients + 14 healthy                                                                                                    | **Yes**                                       | Kinect (weak)                                                                      | Yes, CC BY 4.0 [(a)](https://zenodo.org/records/4610859)                                                                |
| UL-RED                  | 22 rehab moves, 10 people                                                                                                   | No                                            | OptiTrack, 250 fps                                                                 | Article CC BY; data licence (c) [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC12062305/)                               |
| BONES-SEED              | 142k motions, 288 h, 522 people; sport ≈4k; exercise share unknown [(a)](https://huggingface.co/datasets/bones-studio/seed) | None stated                                   | Mocap                                                                              | **Restricted**, see below                                                                                               |
| OpenCap LabValidation   | 10 people; squat, sit-to-stand                                                                                              | No label stated                               | Markers + force plates                                                             | Licence not shown [(a)](https://simtk.org/projects/opencap)                                                             |
| CMU                     | General mocap                                                                                                               | No                                            | Markers                                                                            | In products yes, resale no (as relayed by [4TU](https://data.4tu.nl/datasets/0448aab2-3332-449f-a8e2-d208cb58c7df) (a)) |
| REHAB24-6               | 6 moves, 1,072 reps                                                                                                         | **Yes**                                       | OptiTrack                                                                          | **No**, CC BY-NC [(a)](https://zenodo.org/records/13305826)                                                             |
| Fit3D                   | 47 exercises, 611 recordings                                                                                                | Not stated [(a)](https://fit3d.imar.ro/fit3d) | Vicon                                                                              | **No**, training included [(a)](https://fit3d.imar.ro/legal)                                                            |
| FLAG3D                  | 60 activities, 180k sequences                                                                                               | No [(a)](https://arxiv.org/pdf/2212.04638)    | Vicon                                                                              | **No** [(a)](https://andytang15.github.io/FLAG3D/License_FLAG3D.pdf)                                                    |
| FLEX                    | 20 loaded lifts, 38 people                                                                                                  | Error types + scores                          | Markerless                                                                         | **No** [(a)](https://arxiv.org/html/2506.03198v4)                                                                       |
| M3GYM                   | 500+ actions, 47M frames                                                                                                    | Expert assessment                             | 8 cameras                                                                          | **No** [(a)](https://finalyou.github.io/M3GYM)                                                                          |
| QEVD                    | 148 exercises, 474 h                                                                                                        | Fine attributes                               | Video                                                                              | Research only [(a)](https://www.qualcomm.com/developer/software/qevd-dataset)                                           |
| AMASS                   | General                                                                                                                     | No                                            | Markers                                                                            | **No**, training banned [(a)](https://amass.is.tue.mpg.de/license.html)                                                 |

- Licence missing or conflicting, so avoid: EC3D (362 sequences, 11 labels) [(a)](https://arxiv.org/pdf/2208.03257), MM-Fit [(a)](https://mmfit.github.io/), KIMORE [(a)](https://vrai.dii.univpm.it/node/204704), Fitness-AQA (contradictory) [(a)](https://zenodo.org/records/7310289), Waseda squat [(a)](https://hi.cs.waseda.ac.jp/~ogata/Dataset.html).
- Off-topic: AthletePose3D (running, throwing, skating) [(a)](https://arxiv.org/html/2503.07499v2), 100STYLE (walking, CC BY) [(a)](https://zenodo.org/record/8127870), LaFAN1 (BY-NC-ND) [(a)](https://github.com/ubisoft/ubisoft-laforge-animation-dataset). Motion-X: non-commercial [(a)](https://github.com/IDEA-Research/Motion-X). HumanML3D inherits AMASS limits (c). AddBiomechanics: 70+ h, mostly gait; paper states no licence [(a)](https://arxiv.org/pdf/2406.18537).

**BONES-SEED terms [(a)](https://bones.studio/info/seed-license):** for non-profit academics, or commercial entities under $1M revenue; training allowed. No public re-upload, no **competing or substitutable (synthetic) dataset**, attribution required. **(b)** It clashes with a public repo and a "motion database" product, and an individual may not qualify. Do not build on it without written permission.

## C. Automatic generation

**Video → 3D**

| Tool              | Licence                                                                                                                                                                   | Accuracy                                                                          |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **GEM-X**         | Code Apache; weights NVIDIA Open Model, commercial OK [(a)](https://huggingface.co/nvidia/GEM-X/blob/main/README.md)                                                      | 4.50° mean, 15 DoF [(a)](https://arxiv.org/pdf/2607.17639)                        |
| **SAM 3D Body**   | SAM License: no commercial ban or revenue cap found; you own derivatives; military use barred [(a)](https://huggingface.co/facebook/sam-3d-body-dinov3/blob/main/LICENSE) | 4.66°, same study                                                                 |
| OpenCap Monocular | Code Apache; built on WHAM + SMPL                                                                                                                                         | 4.8° [(a)](https://arxiv.org/pdf/2603.24733)                                      |
| OpenCap, 2 phones | Commercial use via Model Health                                                                                                                                           | 4.5° overall, squat 4.1° [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC10586693) |
| GVHMR             | Non-commercial [(a)](https://github.com/zju3dv/GVHMR/blob/main/LICENSE)                                                                                                   | –                                                                                 |

TRAM, PromptHMR, WHAM licences: (c); assume SMPL-bound.

- The 4.5° figures come from nine healthy adults **after per-joint calibration**. Another study using SAM 3D Body on the same dataset found **19–21° hip-flexion error in sit-to-stand** [(a)](https://cvbw2026.github.io/assets/papers/14.pdf).
- Floor poses: SAM 3D Body gets 71% body keypoints lying down, no 3D figure reported [(a)](https://arxiv.org/pdf/2602.15989). A 2026 review reports no floor-task validation [(a)](https://arxiv.org/pdf/2609.18667).

**Text/constraints → motion**

- **Kimodo**: code Apache; SOMA weights NVIDIA Open Model, SMPL-X weights R&D only; <3 GB VRAM with CPU text encoding [(a)](https://github.com/nv-tlabs/kimodo). NVIDIA claims no ownership of outputs [(a)](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/).
- Takes joint keyframes, 10 s maximum; weakest outside locomotion, gestures, combat, dance and everyday actions [(a)](https://huggingface.co/nvidia/Kimodo-SOMA-SEED-v1.1). Constraint error ~3 cm; foot skate about twice real mocap [(a)](https://research.nvidia.com/labs/sil/projects/kimodo/docs/benchmark/results.html). **(b)** Use it for natural in-betweens, never as truth.
- MDM/MoMask weights: (c).
- LLMs alone place body parts right 50–75% of the time and are poor at exact rotations [(a)](https://arxiv.org/html/2505.21531v2). **(b)** An LLM may draft specs; numbers need a citation.

**Physics:** ProtoMotions is Apache-2.0 and supports SOMA [(a)](https://github.com/NVlabs/ProtoMotions). **(b)** For slow exercises, MuJoCo inverse kinematics plus balance and contact checks suffices; skip learned trackers at first.

**Precedents:** InfiniteForm built fitness poses from keyframes plus sampled variation [(a)](https://arxiv.org/pdf/2110.01330). EGPA synthesises wrong reps by shrinking range and adding compensation, but its reported gains contradict each other [(a)](https://arxiv.org/html/2506.09833v1).

**Phone noise (b):** run the real BlazePose on the CC BY video set, compare with GEM-X/SAM 3D Body, and fit per-joint, per-view bias, jitter and dropout. Apply that to generated motion.

## D. Exercise knowledge

- free-exercise-db: Unlicense, 800+ exercises, muscles and instructions, **no angles** [(a)](https://github.com/yuhonas/free-exercise-db).
- wger: Creative Commons, varies per entry [(a)](https://raw.githubusercontent.com/wger-project/wger/master/README.md). ExerciseDB: terms unreadable (c).
- Ontologies: EXMO, 434 classes on prescription, no angles mentioned [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC11655637).
- CDC range-of-motion norms by age and sex, 600+ people; the data file is limited to health statistics [(a)](https://archive.cdc.gov/www_cdc_gov/ncbddd/jointrom/index.html).
- Angles found: deep squat above; forward lunge knee 117±6°, hip 93±7° (n=9; the paper's own table disagrees) [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC4641539); push-up elbow studied from 100° to 20° [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC4327800); bridge knee 60/90/120° [(a)](https://pmc.ncbi.nlm.nih.gov/articles/PMC11981018/).
- **(b)** I found no machine-readable angle table for all exercises. Yo must build one, with a source per number. Population averages are not safety limits.

## E. QC without people

Accept only if all pass **(b)**: constant bone length → soft limits → foot/hand contact, floor, balance → jerk → rep closes → GEM-X and SAM 3D Body agree → reprojection fits → re-measuring recovers the spec. Otherwise discard, never repair silently.

Evidence:

- LIMMT's automatic physics score plus diversity: 3% of AMASS beat all of it for robot tracking (95.6 vs 94.2%). Yet the _best-scoring_ slice was not the best data [(a)](https://arxiv.org/pdf/2606.06953).
- Conformal prediction needs exchangeable data; video breaks this, giving 81–89% coverage against a 90% target [(a)](https://arxiv.org/html/2412.10431v1).
- Marker mocap errs too: 15 REHAB24-6 reps were flagged as faulty [(a)](https://arxiv.org/pdf/2610.01188).

**Cannot guarantee (b):** technique is correct or safe for this person; shared model bias (two models can agree and be wrong); axial rotation, valgus, spine shape; that simulated errors resemble real or patient errors; new exercises with no mocap. Hold out **UI-PRMD by person** as the fixed exam, and label uncovered exercises "unvalidated".

## F. Compute (GPU prices [(a)](https://www.runpod.io/pricing); totals (b))

| Job                        | Estimate                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Procedural generation + QC | CPU, ~$0                                                                                                                                          |
| Video → 3D, 45k frames     | Fast variant ~65 ms/frame on an RTX 5090 [(a)](https://arxiv.org/html/2603.15603v1) ≈ 1 h; original at ~3 s ≈ 38 h ≈ $33 on an RTX 4090 ($0.89/h) |
| Kimodo                     | One rented 4090, likely <$20; speed unpublished                                                                                                   |

A first version is plausibly under $100. Store specs and seeds, not motions (megabytes, not gigabytes).

**Needs the owner's yes:** GPU spend; accepting gated model licences; any upload of their own video.
