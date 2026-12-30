# Live engine research (2026-12-30)

(a) = page read through a fetch-and-extract tool (long PDFs partly; tables not checked by eye). "abs" = abstract only. (b) = my inference. (c) = unverified.

## Bottom line (b)

- Run the **rig state and matcher at 120 Hz**; let the camera correct it at 30-60 Hz. 120 Hz _observation_ adds cost, not coaching accuracy.
- No source shows accurate correction of ANY unseen exercise. What transfers is **single-example matching plus explicit geometry**. Learned judges do not yet.
- Error is mostly bias (view, depth, occlusion), not sampling rate: invest in uncertainty and in staying silent.

## A. 120 Hz reality

- iPhone 15 Plus: A16, 16-core Neural Engine; front camera 1080p to 60 fps, "Slo-mo video support for 1080p at 120 fps" (a) https://support.apple.com/en-gb/111830. Its page lists no ProMotion; the 15 Pro page lists "up to 120Hz" (a) https://support.apple.com/en-us/111829. So the Plus screen is 60 Hz (b): **120 Hz cannot be seen on this phone.**
- Rates outside the format's `videoSupportedFrameRateRanges` raise an exception (a) https://developer.apple.com/documentation/avfoundation/avcapturedevice/activevideominframeduration.md. Whether VisionCamera delivers front 120 fps to a frame processor: (c), test on device.
- Under `shutdown` system pressure capture is interrupted; Apple recommends frame-rate throttling (a) https://developer.apple.com/documentation/avfoundation/avcapturedevice/systempressurestate-swift.property.md. Auto frame rate drops 60-30-24 in low light (a) https://developer.apple.com/documentation/avfoundation/avcapturedevice/isautovideoframerateenabled.md. At 120 fps exposure is ≤8.3 ms, two stops less light than 1/30 s (b).
- Pose speed: INT8 RTMPose-style net on **iPhone 15: 15.58 ms, 63.0 FPS, 23.4 mJ**; thermals not reported (a) https://arxiv.org/pdf/2609.02854. BlazePose on Pixel 4 GPU: Lite 8, Full 9, Heavy 22 ms (a) https://arxiv.org/pdf/2206.11678.pdf. No official A16 figure for MediaPipe found (c).
- Live can be slower: one developer reports 1.34 ms offline vs 15.96 ms live for a non-pose Core ML model (a) https://developer.apple.com/forums/thread/817111. Verdict (b): 30 safe, 60 plausible, 120 every-frame not realistic beside UI and audio.
- Bandwidth: a barbell-squat study filtered at 6 Hz, sampled at 250 Hz (a) https://pmc.ncbi.nlm.nih.gov/articles/PMC9501107; running: optimum 10 Hz (a) https://pmc.ncbi.nlm.nih.gov/articles/PMC3916920/. 30 fps (Nyquist 15 Hz) covers controlled exercise; prefer 60 for jumps (b).
- Prediction (b, sinusoid, 90° range): constant-velocity error over 33 ms ≤1.0° at 1 Hz and 0.25° at 0.5 Hz; over 100 ms ≤8.9° and 2.2°. Predict one frame, not three.
- Estimators: an adaptive UKF on an OpenSim skeleton ran ~144 frames/s on a laptop, but its 10-sample smoother adds 100 ms at 100 Hz (a; IMU input) https://link.springer.com/article/10.1007/s10439-025-03807-x. One Euro trades jitter against lag with two parameters (a) https://gery.casiez.net/1euro/.
- Latency: mirror-avatar motor performance worsened above 75 ms (64.8% at 75, 61.4% at 125 ms; n=10) (a) https://cg.cs.tu-dortmund.de/publications/2016-latency.pdf. Time spoken cues to the next rep (b). Audio threshold: not found.

**Gate proposal (b):** (1) filter + rig + matcher step p99 <8.33 ms on A16 during a 20-min session; (2) capture-to-overlay p95 ≤75 ms; (3) timestamp-driven, identical decisions when replayed at 30/60/120; (4) no `serious` pressure.

## B. Landmarks to valid rig

- Closest fit to Yo: BlazePose post-processing (line of sight, bone ratios by Kalman filter, per-frame optimisation). 25 people, 7 physio exercises, Vicon: angle error 12.3°→10.6°, MPJPE -10.2%, bone-length variance -94.3%. Runs on a server; no runtime given (a) https://arxiv.org/html/2512.06783v1. **Bones become steady; angles improve only modestly.**
- OpenCap Monocular: 4.8° rotational MAE, 48% better than CV+IK; 10 healthy adults; squat, sit-to-stand, walking; 45° view. <2 min per 10 s video on an RTX 4090, so offline only (a) https://arxiv.org/pdf/2603.24733
- InstantHMR (Nov 2026): 204 rig parameters, 5.49 ms on Galaxy S23 NPU, 30 FPS for 5 min; "we did not evaluate Apple's Neural Engine"; weights non-commercial, commercial variant 23 mm worse (a) https://arxiv.org/pdf/2611.09195. Licence blocks it now (b).
- Trust: a review of 39 studies finds single cameras most credible for sagittal hip/knee; ankle, frontal/transverse and occluded side weaker (a) https://www.jmir.org/2026/1/e91609. Best view was 15-30° off frontal by exercise, and 2D separated errors ~9.2% better than 3D (a; 5 people, 3 exercises) https://arxiv.org/pdf/2609.35726
- Design (b): ~20-30 DoF rig; bone lengths fixed at calibration; error-state Kalman filter with joint limits; output **angle + variance**. High variance means that joint is not judged.

## C. Matching that needs no per-exercise training

| Method                       | Evidence                                                                                                              | Any exercise?                              |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Open-end DTW                 | Partial series 0.898 vs 0.447 for global DTW (a, abs) https://iris.cnr.it/handle/20.500.14243/207419                  | Yes, needs a template                      |
| Weighted open-end DTW        | 3-7 ms, near offline DTW at 120 Hz mocap; squat only (a) https://cg.cs.tu-dortmund.de/publications/2017-alignment.pdf | Yes; learned weights are per exercise      |
| Single-exemplar segmentation | Real-time from one rep, depth sensor (a, abs) https://irep.ntu.ac.uk/id/eprint/36241                                  | Yes                                        |
| ProMP + phase                | Gives variance; 13-20 demos per task (a) https://www.ias.tu-darmstadt.de/uploads/Team/PubGJMaeda/phase_estim_IJRR.pdf | Fit per exercise                           |
| Periodic autoencoder         | Unsupervised, 1 s windows; can confuse left/right; no inference time (a) https://arxiv.org/pdf/2407.18946             | One shared model; quality judging untested |

Learned models on unseen exercises:

- LiFT zero-shot recognition: 20.8% (KIMORE), 16.7% (UI-PRMD); MediaPipe input cut detection 14.5% (a) https://arxiv.org/html/2506.06480v1
- X-AQA (Nov 2026) held-out: SRCC 24.4 ± 8.5; best general model 31.5 ± 6.8 (×100) (a) https://arxiv.org/pdf/2611.28548v1
- Few-shot IMU counting, 28 held-out exercises, 5 registered reps: F1 0.53-0.93 (a) https://arxiv.org/html/2410.00407v2

HSMM, GP, contrastive embeddings: no exercise evidence read (c).

**Recommendation (b):** phase tracker (constrained, monotonic open-end DTW) against a template with mean and _tolerance band_ per phase and joint; the user's own accepted reps narrow it. The user picks the exercise; do not rely on recognition. Learned embeddings only for offline database search.

## D. Deviation to one cue

- VLM coaches invent faults: hallucination 74.26% (best) to 97.3% over 22 exercises, LLM-judged (a) https://arxiv.org/html/2508.07501v3. **Do not let an LLM decide the error.**
- Without motion-quality context BioCoach METEOR fell 0.312→0.133; no unseen-exercise test (a) https://arxiv.org/html/2603.26938
- PoseFix turns 3D joint differences into text by rules: 135k annotations in under 15 min (a) https://arxiv.org/html/2309.08480v2. Copy this pattern in Korean templates (b).
- Achievable bar: phone app vs two physiotherapists, 24 osteoarthritis patients, 6 exercises: agreement 0.828 vs 0.833 between therapists; two authors employed by the maker (a) https://pmc.ncbi.nlm.nih.gov/articles/PMC8317029.
- Less is better: feedback only outside tolerance on key elements gave 6-7% better retention (30 young gymnasts) (a) https://pmc.ncbi.nlm.nih.gov/articles/PMC3796837/. Concurrent feedback gains can vanish at retention; bad thresholds make learners chase noise (a) https://www.doi.org/10.3758/S13423-012-0333-8
- External-focus wording beat internal (a, abs) https://oasis.library.unlv.edu/kns_fac_articles/424/. A 2024 re-analysis title blames reporting bias (c; PubMed blocked).

**Rule (b):** candidate = deviation beyond (tolerance + 2σ measurement) in ≥2 of 3 reps. Rank by safety > root joint in the chain > size > past response. Say ONE; then fade.

## E. Self-improvement without harm

- One user is little data: in a mobile-health bandit (≤450 decision points/person), person-specific learning "barely moved"; pooling cut simulated regret 26%; probabilities clipped [0.1, 0.8] (a) https://link.springer.com/10.1007/s10994-021-05995-8
- Clipping (e.g. [0.35, 0.75]) enables off-policy analysis; that team truncated its reward to avoid _overbrushing_ (a) https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9881427/
- Self-label drift: continuous adaptation on estimated 2D gave 138.5 mm vs 65.5 with true 2D; reset per video 120.4 (a) https://arxiv.org/html/2503.11194v1. **Never update pose weights on device.**
- Reward hacking: a counting model collapsed to answering "10" (a) https://arxiv.org/html/2604.23407v1
- Federated learning: 24 clients, F1 ~68% (a) https://arxiv.org/html/2506.16840v1; no use for one user (b).

**Design (b):** learn only (1) bone lengths, (2) bounded personal tolerance, (3) which _pre-approved wording_ works. "Worked" = target error falls beyond noise over the next 3 reps, no other joint worsens, range is kept, and it still holds next session uncued. Randomise some cue/no-cue moments, or natural recovery looks like success. Never learn: safety limits, range/load increases, pain handling. Pain report = stop, outside the learner. Keep a frozen reference, versioned state and rollback.

## F. Regulatory line (official pages; not legal advice)

- **FDA** (6 Jan 2026): general wellness covers logging/trending exercise and "Claims to improve general mobility"; excludes "A claim to restore a structure or function impaired due to a disease or condition" (a) https://www.fda.gov/media/90652/download.
- **Korea**, Digital Medical Products Act Art. 2(2): covers disease diagnosis, treatment, prognosis; item (d): products for "assisting rehabilitation" _designated by the Minister_ (a) https://elaw.klri.re.kr/kor_service/lawViewMultiContent.do?hseq=69655
- Health-support devices are currently limited to PPG heart rate, PPG SpO2, BIA body composition, step count; camera posture is not listed (a) https://www.law.go.kr/LSW/flDownload.do?flSeq=161209721
- MFDS revised its wellness criteria on 2026-02-12 (a) https://www.mfds.go.kr/brd/m_1059/view.do?seq=15229. **The PDF with examples was unreadable here; a person must read it before launch.**
- Line (b): "exercise form coaching" stays on the wellness side. "Treats knee pain", "post-surgery rehab", diagnosis or prescribing crosses it. Yo's rehab use is the risk.

## G. GenoView-InverseKinematics (reviewed 2026-12-30)

Source: <https://github.com/orangeduck/GenoView-InverseKinematics>. The licence file, `genoview.c`
and the README were read in the repository; the author's article and sibling READMEs through a
summarising tool. The listing of its `resources` folder could not be opened.

- **What it is.** A C/raylib desktop viewer that cleans up finished animation: closed-form two-bone
  leg IK with a soft clamp near full extension, a foot lock with blending, and an offline relaxation
  over the clip. No camera input, noise handling, arms or joint limits.
- **Licence.** Code: MIT, © 2024 Daniel Holden. The Geno character is "free for non-commercial research
  use" according to the author's other READMEs, and the demo clips carry LAFAN1 names (CC BY-NC-ND).
  Neither can be used here.
- **Adopted.** The soft extension clamp, as an idea for the offline generator.
- **Tried and rejected.** Pinned feet with fixed bones for the live squat knee (`legfit.py`): passed on
  rendered people, failed on real clips.
- **Left out.** The character on screen and as a rendered test person.

## Open tests

A16: 60 fps pose for 20 min (heat, p99); front 120 fps delivery; false-cue rate on correct reps by real people (target <1 per set).
