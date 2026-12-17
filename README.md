# Project2027
Personal Dashboards

## Scripts

| Script | Widgets |
| --- | --- |
| `Project2027.js` | Nutrition, academics, performance, physique, training, schedule (widget parameter picks the mode) |
| `Project2027Training.js` | **05 / Training**: today's gym routine from the Fitness & Workout Log app |

## 05 / Training widget

A large widget (medium and small also work) that reads the gym app's synced data:

- today's planned routine, or the workout in progress, or a done/rest-day state;
- the gym app's own front/back anatomical figure with today's muscles (white = main,
  gray = secondary). It comes from react-native-body-highlighter (MIT, © 2022 ELABBASSI Hicham);
  `node tools/body-paths.mjs <path to that package>` regenerates the embedded `BODY_PATHS`;
- each exercise with its target, the previous session's sets (weight × reps), a progression
  sparkline over the last six sessions and the change since last time (e1RM for weighted lifts);
- this week's working sets per muscle group, and sessions this week against Project 2027's
  `workouts` goal;
- on the extra-large (taller) widget, also: the week's plan Monday → Sunday with done marks,
  progression of your most-logged lifts (best set and e1RM trend) and your last three sessions;
- loads show in the unit the routine was programmed in (lb or kg);
- tapping the widget opens `fitnesslog://start/today`, which starts today's routine in the app
  (or resumes an unfinished workout).

### Setup

1. In the gym app: sign in to sync, and set **Profile → Weekly plan**.
2. Add `Project2027Training.js` to Scriptable and run it → **Connect gym account**. Enter the same
   Supabase project URL and **publishable** key the app uses (`EXPO_PUBLIC_SUPABASE_URL`,
   `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), plus your email and password.
3. Add a large Scriptable widget and choose `Project2027Training`.

### Data and privacy

- Reads only, as you: row-level security limits every query to your own `sync_record` rows.
  Never enter a secret or service-role key; the script refuses one.
- The session, and the password only if you choose "Remember", are kept in the iOS Keychain.
  Nothing secret is stored in files or in this repository.
- Refreshes about every 15 minutes (iOS decides the exact timing). Data and the exercise catalog
  (from the public SWEProject1 repo) are cached in Scriptable's Documents folder, so the widget
  shows the last data with an OFFLINE label when there is no connection.
- Workouts logged offline appear once the app has synced them.
