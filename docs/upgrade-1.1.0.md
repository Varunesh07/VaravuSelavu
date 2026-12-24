# VaravuSelavu 1.1.0 engineering report

## Release status

Release candidate on branch v1.1 based on cd63e4d. The initial working tree was clean. The branch is for review and manual merge. The signed upgrade is still unverified.

## Audit and changes

The original Expo 58 and React Native 0.88.1 app used Expo Router, SQLite, Zustand and Groq native functions. Manual edits wrote through transaction helpers, bumped dataVersion, scheduled a debounced backup and showed Panda feedback. Chat immediately ran read tools. Its error path could substitute current-month figures. Home combined all-time totals and independently scoped charts.

The audit confirmed permissive money conversion, fixed Kolkata dates, month-relative week numbering, discarded chart rows, invalid arguments replaced with defaults, limited transaction retrieval, unsafe backup replacement, a migration using the latest version constant and cached initialization failures. Package metadata and the app constant said 1.0.0 while Expo said 1.0.1. CI used Node 20. The installed React Native package requires ^22.13.0, ^24.3.0 or >=26.0.0. Development and CI now use 22.19.0.

### Action engine and data integrity

- The original summary, category breakdown, trend, transactions, period comparison and chart tools remain. Invalid input returns an error to the tool loop. Missing date bounds default according to each tool. Invalid or excessive ranges never silently switch to current-month figures. Transaction pages carry IDs, total match count, gross amount and pagination. The page limit is 15.
- Groq uses [GPT-OSS 120B with a GPT-OSS 20B fallback for unavailable models](https://console.groq.com/docs/deprecations) with a 25-second request-loop deadline, four requests and six calls. There is no arbitrary model fallback. The device supplies local dates. Retrieved notes and categories are untrusted. Requests include recent chat context and category names. No model receives a SQL interface or confirmation capability.
- get_categories supplies visible IDs and types. search_transactions defaults to all dates. prepare_transactions validates one to twenty entries. prepare_update_transaction and prepare_delete_transaction require a candidate from a search in the current turn. Multiple returned candidates require a local selection. prepare_undo_action looks up a committed receipt in this chat and directs the user to its Undo control.
- Schema 3 follows explicit transactional migrations 1 and 2. panda_actions holds an autoincrement ID, unique message reference, state and JSON snapshots. The app retains up to 50 pending and 50 resolved actions. Deleting a chat also removes its receipts. A trigger queues expired deletion photos in retired_photos. Cleanup checks current records and retained receipts before removing managed files.
- A native card persists edits on Done. Confirmation conditionally claims the exact pending payload inside an exclusive SQLite transaction. It checks original records, validates categories and positive safe integer paise, runs CRUD and records the receipt atomically. Rollback leaves the previous state available. Failure feedback is displayed in the card. Executing is transactional and failures do not leave an executing lock. Undo checks the saved result before reversing it. An update preserves the photo. A deleted record retains its original ID for restoration.
- After commit the app refreshes Zustand, history, dashboard and Panda feedback and schedules backup. Backup failure is reported independently. Pending actions survive local restarts. Backups carry action ID, message ID, kind and state. Imported history is deliberately read-only. Full undo snapshots and executable proposals stay local.

### Voice and dashboard

[Android speech recognition](https://github.com/jamsch/expo-speech-recognition) 58.2.0 matches the Expo SDK line. The installed package targets React Native 0.88.1 in development. Android on-device mode avoids a mandatory upload and a second cloud request compared with [Groq Whisper](https://console.groq.com/docs/speech-to-text). Provider mode may require internet. English and Tamil are selectable. Mixed speech accuracy is unknown. Capture is single-use, requests no persistent recording, stops after 25 seconds and aborts on blur, cancellation or backgrounding. The user edits the transcript and sends it through the usual chat flow. Offline speech availability depends on installed language support. Manual Add remains independent of Groq.

Home persists the chosen range. This month and the last three calendar months end today. Custom dates are inclusive up to 366 days. The database aggregates by date in paise. Missing dates contribute zero. Ranges through 31 days use daily points, through 210 days use Monday weeks, and longer ranges use calendar months. Partial boundary weeks include only selected dates. Chat can request coarser buckets. Running spending begins at zero. Period net is income less expenses. Recorded balance covers all entries. Previous-period comparisons use the preceding equal number of days and omit percentage change when prior spending was zero.

The SVG line and paired zero-baseline bars support point selection and accessibility adjustments. The existing Gifted Charts donut shows five categories plus Other with expandable details. Insights include mean daily spending, record count, largest expense and top category. No network is needed.

### Backups and privacy

Versioned SAF files receive new names and exact read-back verification. Earlier files remain available and require manual retention management. Transactions, categories, messages and references are checked before restore. The Groq key remains in SecureStore. Manual encrypted exports embed photos. VS1 uses Noble AES-256-GCM, PBKDF2-HMAC-SHA256 with 600,000 iterations, a 16-byte salt and 12-byte nonce from Expo Crypto. The passphrase is not stored. Encrypted exports buffer images in memory. Check memory use on large libraries. Plain automatic backups can be paused. Pre-reset copies remain plain. Plain photo recovery requires the corresponding backup folder and sidecar files.

## Verification

| Check | Result |
| --- | --- |
| Baseline Jest | 71 passed, 0 failed in 8 suites |
| Final Jest | 114 passed, 0 failed in 10 suites |
| TypeScript before and after | Passed with no emit |
| Whitespace check | Passed |
| Lint | No project script configured |
| Expo Android prebuild | Reported completion and generated native files. The lingering CLI was interrupted after generation |
| Android production bundle | Expo export produced Hermes bytecode |
| Gradle assembleRelease | Blocked before compilation. JAVA_HOME points to missing D:\GridSense\jdk11. Java and adb are absent from PATH and the usual Android SDK directory was absent |

Tests use Node's experimental SQLite adapter against the application queries and migrations, mocked Groq calls, mocked Android speech events and a simulated SAF provider. They include a 3,001-record chart, leap dates, sparse periods, cancellation, stale snapshots, duplicate confirmation, rollback, undo, backup failure, legacy restore, photo sync and authenticated encryption tampering. Mocked multilingual results test transport and review inputs only. No live Groq credentials were available. The user reviewed the updated chat cards in Expo Go. Voice requires a native build and remains untested on a device.

## Release checks still required

1. Use JDK 17, Android SDK and the original release keystore. Confirm the signing certificate matches the installed 1.0.1 APK. The existing signing script can fall back to debug signing without secrets. Do not distribute that fallback.
2. Build and install over a populated 1.0.1 installation. Check categories, photos, chat history, offline CRUD and the schema version. The generated application ID remains com.varunesh.varavuselavu. Base version code is 110. CI adds the workflow run number and checks the requested tag against package metadata.
3. Check native speech permissions, language packs, cancellation, backgrounding, offline behavior and English, Tamil and Tanglish accuracy. Exercise real native function calls and network failure with a test account.
4. Check pending drafts after force-stop, double taps, undo conflicts, narrow screens, large fonts, dark mode, chart interaction, provider failures, encrypted restore and memory use with many photos. Verify the correct folder before testing plain photo recovery.
5. Review the release candidate before authorizing publication. The existing GitHub workflow publishes on execution.

## File inventory

### New files

- `docs/upgrade-1.1.0.md`
- `src/utils/actionDisplay.ts`
- `src/__tests__/speech.test.ts`
- `src/__tests__/upgrade.test.ts`
- `src/components/ActionCard.tsx`
- `src/components/PeriodCharts.tsx`
- `src/components/Voice.tsx`
- `src/db/analytics.ts`
- `src/db/dashboard.ts`
- `src/services/actions.ts`
- `src/services/encryption.ts`
- `src/services/speech.ts`

### Modified files

- `app/(tabs)/chats.tsx`
- `.github/workflows/build-apk.yml`
- `README.md`
- `app.json`
- `app/(tabs)/index.tsx`
- `app/(tabs)/settings.tsx`
- `app/add.tsx`
- `app/chat/[id].tsx`
- `jest.config.js`
- `package-lock.json`
- `package.json`
- `scripts/apply-signing.js`
- `src/__tests__/dates.test.ts`
- `src/__tests__/sanity.test.ts`
- `src/components/BalanceCard.tsx`
- `src/components/SharedChartView.tsx`
- `src/constants.ts`
- `src/db/chats.ts`
- `src/db/index.ts`
- `src/db/reset.ts`
- `src/db/schema.ts`
- `src/db/stats.ts`
- `src/db/transactions.ts`
- `src/services/ai.ts`
- `src/services/backup.ts`
- `src/services/backupTypes.ts`
- `src/services/photos.ts`
- `src/services/prompt.ts`
- `src/services/toolExecutor.ts`
- `src/services/tools.ts`
- `src/utils/dates.ts`
- `src/utils/money.ts`
