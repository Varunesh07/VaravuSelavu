# Varavuselavu

Varavuselavu is a personal finance tracker for Android. Record income and expenses in rupees, explore spending trends, and watch a cute animated panda react as your balance changes. Everyday tracking works offline, and Panda AI Chat is optional.

**[Download the Android APK](https://github.com/Varunesh07/VaravuSelavu/releases/latest)** · [Meet Panda](#meet-panda) · [Developer setup](#developer-setup)

## 1.1.0 local release candidate

The download above points to the latest published release. This upgrade is pending signed Android verification. See the [engineering report](docs/upgrade-1.1.0.md).

- **Home** lets you choose 7 days, 30 days, this month, last month, three calendar months through today, or custom dates up to 366 days. Tap a graph for exact values. Period net cash flow excludes earlier transactions. All-time recorded balance includes them.
- **Chats** accepts requests such as “Spent 120 for lunch and 40 for tea.” Check each proposal, edit or remove items, then confirm or cancel. For changes and deletions, check the original record first. Only a committed local receipt confirms a change. Undo is available on retained receipts if the affected records still match.
- **Voice entry** on Home opens the chat microphone. Choose English or Tamil and grant microphone access. On-device recognition requires device and language support. Android provider mode may send audio online. Edit the transcript before sending it to Panda. Groq requires connectivity and a key. You can always use Add offline.
- **Backups** use separate versioned files. Retain the newest verified copy and its memory photos. Manage older files yourself. In Settings enter a passphrase of at least 12 characters before manual export to include photos and encrypt the backup. Enter it again before restoring through Settings. Lost passphrases cannot be recovered. Automatic and pre-reset copies remain plain. Pause automatic backups in Settings if needed. Restored proposals and receipts are read-only. Local undo history stays on the original installation.

## Install on Android

1. Open the [latest GitHub release](https://github.com/Varunesh07/VaravuSelavu/releases/latest) on your phone.
2. Expand **Assets** and download the file named `Varavuselavu-<version>.apk`. The source code archives are for developers.
3. Open the downloaded APK. If Android asks for permission, allow **Install unknown apps** for the browser or file manager you used.
4. Tap **Install**, then **Open**. You can turn that permission off again after installation.

## Set up your first month

1. Choose **Start Fresh** on first launch, or select an existing Varavuselavu JSON backup to restore your records.
2. Tap **Add** and choose **Money in**. Enter your salary, allowance, or pocket money, select a category and date, then tap **Save Transaction**.
3. Use **Add → Money out** for a purchase. Add a note like “Metro recharge” so you can find it later.
4. Open **Home** to review your totals and explore the pie, bar, and line charts. Use **History** to search by note or category and open an entry to edit or delete it.
5. In **Settings**, choose a backup folder and save a backup before switching phones or uninstalling the app.

## Meet Panda

Panda has seven animated reactions. On **Home**, Panda compares expenses with recorded income. After you save a transaction, a separate reaction gives you immediate feedback.

| Preview | Mood | When you'll see it |
| :---: | --- | --- |
| <img src="src/components/panda/preview-sleeping.gif" width="88" alt="Sleeping panda"> | **Sleeping** | Home has no income recorded yet. |
| <img src="src/components/panda/preview-happy.gif" width="88" alt="Happy panda"> | **Happy** | Spending is below 60% of income on Home. Panda also smiles after an expense that leaves you within your income. |
| <img src="src/components/panda/preview-pleading.gif" width="88" alt="Pleading panda"> | **Pleading** | Spending has reached 60% to 90% of income, including both endpoints. |
| <img src="src/components/panda/preview-crying.gif" width="88" alt="Crying panda"> | **Crying** | Spending has passed 90% of income, even if you still have money left. |
| <img src="src/components/panda/preview-celebrating.gif" width="88" alt="Celebrating panda"> | **Celebrating** | You just saved a **Money in** entry. |
| <img src="src/components/panda/preview-shocked.gif" width="88" alt="Shocked panda"> | **Shocked** | You saved an expense and total spending now exceeds income. |
| <img src="src/components/panda/preview-thinking.gif" width="88" alt="Thinking panda"> | **Thinking** | Panda is preparing a reply in **Chats**. |

For example, with ₹10,000 in income, Panda starts pleading at ₹6,000 spent and cries above ₹9,000. Save an expense that brings spending to ₹10,100 and you'll see the shocked reaction first.

## Optional Panda AI Chat

Open **Settings → Groq API Key**, enter your own Groq key, and save it. Then open **Chats** and ask a question like “Which category did I spend the most on this month?”

Chat requires an internet connection. Your messages, recent chat context, category names and relevant financial data may be sent to Groq to generate answers. You can leave the key unset and still record transactions, view charts, and manage backups.

## Data and backups

Varavuselavu stores records locally in SQLite. JSON backups include transactions, categories, chats, and messages. Keep the files private and copy a recent backup somewhere you can access if you lose your phone.

**Restoring a backup replaces the current records.** Save a copy of your current data before restoring. The Groq API key is excluded from backups, so enter it separately on a new device if you use chat.

## Developer setup

The app uses Expo SDK 58, React Native 0.88, TypeScript, Expo Router, and Zustand.

### Run on Android

Install Git, Node.js 22.19.0 (the CI version), npm, JDK 17, and Android Studio with the Android SDK and platform tools. Set `ANDROID_HOME` to your SDK directory and add its `platform-tools` directory to your PATH.

```sh
git clone https://github.com/Varunesh07/VaravuSelavu.git
cd VaravuSelavu
npm ci --legacy-peer-deps
```

Start an emulator in Android Studio's Device Manager or connect an Android phone with USB debugging enabled. Check that the device appears as authorized, then build and launch the app.

```sh
adb devices
npm run android
```

The first build generates the native Android project and installs the app. For later JavaScript or TypeScript changes, run `npm start` and press **a** to open Android. Run `npm run android` again after changing native dependencies.

### Check your changes

```sh
npm test -- --runInBand
npx tsc --noEmit
```

### Project layout

| Path | Contents |
| --- | --- |
| [app/](app/) | Tab navigation, transaction editor, and chat screens |
| [src/components/panda/](src/components/panda/) | Animated panda component, frames, and GIF previews |
| [src/utils/pandaMood.ts](src/utils/pandaMood.ts) | Home and transaction reaction rules |
| [src/db/](src/db/) | SQLite schema, transactions, categories, and statistics |
| [src/services/](src/services/) | AI requests, key management, backups, and settings |
| [src/store/](src/store/) | Shared app data and theme state |

### Android releases

The [Build Android APK workflow](.github/workflows/build-apk.yml) runs manually or when a tag beginning with `v` is pushed. It runs tests, generates the Android project, builds a release APK with Gradle, and attaches it to a GitHub release.

