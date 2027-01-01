# GATE Progress Tracker

An offline Android app for GATE 2027, CS and DA papers.

- **Today:** what to study, worked out from the topics left and your target dates. Change a date and the plan changes with it. A missed day is spread over the days left.
- **Syllabus:** tick, skip or resize each topic. Topics in both papers are ticked once.
- **Questions:** 3,821 previous questions by topic, with answers checked and a record of what you got right. Add the three free [GATE Overflow 2027 volumes](https://github.com/GATEOverflow/GO-PDFs/releases/tag/gatecse-2027) once.
- **PDFs:** keep PDFs by subject and topic, and open them in your phone's PDF viewer.
- **Theme:** light, dark or black background, and any colour.

The app has no internet permission. Progress and PDF copies stay on the phone, and **uninstalling the app deletes them**, so keep your original PDFs. Updates keep everything.

## Install

On the phone, open [the latest release](https://github.com/simha-sage/gate-progress-tracker/releases/latest), download `gate-tracker.apk` and open it. Android asks you to allow installs from your browser. Needs Android 13 or later.

## Change the app

| What | Where |
|---|---|
| Topics and starting sizes | `app/src/main/assets/syllabus.js` |
| Daily plan rules | `app/src/main/assets/plan.js` |
| Screens | `app/src/main/assets/app.js`, `quiz.js`, `style.css` |
| Which book section belongs to which topic | `tools/topic_map.py`, then run `tools/build_index.py` |
| Storage, file picker, opening PDFs | `app/src/main/java/` |

GitHub Actions tests and builds every push to `main`. To publish an update, raise `versionCode` and `versionName` in `app/build.gradle`.

Run the quick tests with `node --test test/*.test.js`.

**Signing key:** `app/debug.keystore` is public on purpose, so every build can update the last one. It means anyone could sign an APK that Android accepts as an update, so only install APKs from this repository's releases. Replace it with a private key before sharing the app widely.

**Questions:** this repository holds no question text, because we found no licence for reusing the books. It has only an index: where each question is on the page, its answer and its topic. The app draws questions from the user's own PDFs, and accepts only the exact files the index was made from.

Syllabus source: the official [GATE 2027 papers and syllabus](https://gate2027.iitm.ac.in/exam_papers_and_syllabus). The topic split and sizes are our own. Exam dates are tentative.
